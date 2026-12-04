import TypedEmitter from '../../utils/TypedEmitter';
import { CoinFlipSession } from './CoinFlipApi';
import CoinFlipApi from './CoinFlipApi';
import { RequestError, ReadyInfo } from '../../core/GameSession';
import { CoinFlipWelcome, CoinSide, Quote, Round } from '../../types/coinflip';

/**
 * Round lifecycle (the brief's diagram):
 *   idle -> requesting -> presenting -> acknowledging -> settled -> idle
 *   + recovering: we don't know what happened to a request (drop / timeout); wait for the next
 *     welcome, which says whether a round exists.
 * Before the first welcome the state is 'connecting'.
 */
export type RoundState = 'connecting' | 'idle' | 'requesting' | 'presenting' | 'acknowledging' | 'settled' | 'recovering';

export type ConnectionStatus = 'connecting' | 'ready' | 'reconnecting' | 'replaced' | 'failed';

/** Things worth telling the player. The scene turns them into text. */
export type Notice =
    | { kind: 'flip_failed' }              // INTERNAL: no round was created
    | { kind: 'insufficient_balance' }
    | { kind: 'invalid_bet' }
    | { kind: 'quote_expired' }            // re-quoted, the player confirms by flipping again
    | { kind: 'bet_not_placed' }           // a lost request turned out not to have created a round
    | { kind: 'multiplier_updated', multiplier: number }   // quote_changed while idle
    | { kind: 'session_reset' }            // the server could not resume our session
    | { kind: 'error', code: string };

export type PresentInfo = {
    /** The round came back from the server after a drop / reload (welcome.openRound or ROUND_OPEN). */
    recovered: boolean,
    /** The multiplier we showed when the player flipped, if the server applied a different one. */
    quotedMultiplier: number | null,
};

export type RoundEvents = {
    state: [state: RoundState, old: RoundState],
    connection: [status: ConnectionStatus],
    /** A balance the server sent. */
    balance: [balance: number],
    /** The multiplier quoted for the current bet; null while there is none. */
    quote: [quote: Quote | null],
    /** Start the coin spinning: a round was requested (result unknown). */
    spin: [],
    /** Stop the spin, there is no result: the server refused, or the request never created a round. */
    abort: [],
    /** Land the coin on round.result and show the outcome, then call presentationDone(round.id). */
    present: [round: Round, info: PresentInfo],
    /** The round is settled; `balance` is the server's balance after it. */
    settled: [round: Round, balance: number],
    notice: [notice: Notice],
};

/**
 * Drives one coin flip table from what the server says. It decides nothing about the game:
 * results, multipliers, payouts and balances are only ever the server's. It only decides what
 * to ask and when, and what state to show while waiting.
 *
 * The scene calls setBet / setPick / flip / presentationDone / takeOver / retry and draws the
 * events. A scene that attaches late (the welcome can arrive during the loading screen) calls
 * sync() to get the current picture.
 */
export default class RoundController extends TypedEmitter<RoundEvents> {
    private _session: CoinFlipSession;
    private _api: CoinFlipApi;
    private _state: RoundState = 'connecting';
    private _connection: ConnectionStatus = 'connecting';

    private _bet: number;
    private _pick: CoinSide;
    private _quote: Quote | null = null;
    /** The round being requested / presented / acknowledged. */
    private _round: Round | null = null;
    private _quotedMultiplier: number | null = null;
    private _recovered: boolean = false;
    /** Bumped on every quote request, to drop replies for an older one. */
    private _quoteRequest: number = 0;
    /**
     * The server deletes a quote when a round is placed with it (and keeps it when it refuses the
     * round), so a quote that produced a round can't be used again.
     */
    private _usedQuoteId: string | null = null;
    /**
     * get_quote in flight. The server keeps one quote per bet, so a new request replaces the quote we
     * hold: anything that needs a quote waits for this one instead of using the old one or asking twice.
     */
    private _quoteInFlight: { bet: number, promise: Promise<Quote> } | null = null;

    constructor(session: CoinFlipSession, api: CoinFlipApi, bet: number, pick: CoinSide) {
        super();
        this._session = session;
        this._api = api;
        this._bet = bet;
        this._pick = pick;

        session.on('ready', this._onReady);
        session.on('connectionLost', this._onConnectionLost);
        session.on('reconnecting', this._onReconnecting);
        session.on('replaced', this._onReplaced);
        session.on('failed', this._onFailed);
        session.on('sessionReset', () => this.emit('notice', { kind: 'session_reset' }));
        api.on('balance', balance => this.emit('balance', balance));
        api.on('quoteChanged', this._onQuoteChanged);
    }

    // ---------------------------------------------------------------- getters

    public get state(): RoundState {
        return this._state;
    }

    public get connection(): ConnectionStatus {
        return this._connection;
    }

    public get bet(): number {
        return this._bet;
    }

    public get pick(): CoinSide {
        return this._pick;
    }

    public get quote(): Quote | null {
        return this._quote;
    }

    public get balance(): number | null {
        return this._api.balance;
    }

    /** FLIP is allowed: connected and no round in progress. */
    public get canFlip(): boolean {
        return this._connection === 'ready' && this._state === 'idle';
    }

    /** Re-emits the current picture, for a view that attaches after things happened. */
    public sync(): void {
        this.emit('connection', this._connection);
        this.emit('state', this._state, this._state);
        if (this._api.balance !== null) this.emit('balance', this._api.balance);
        this.emit('quote', this._quote);
        if (this._state === 'presenting' && this._round) {
            this.emit('present', this._round, { recovered: this._recovered, quotedMultiplier: this._quotedMultiplier });
        }
    }

    // ---------------------------------------------------------------- player input

    public setBet(bet: number): void {
        if (bet === this._bet && this._quote) return;
        this._bet = bet;
        this._requestQuote();
    }

    public setPick(pick: CoinSide): void {
        this._pick = pick;
    }

    /** FLIP. Ignored unless canFlip. */
    public async flip(): Promise<void> {
        if (!this.canFlip) return;
        const bet = this._bet;
        const pick = this._pick;
        this._setState('requesting');
        this.emit('spin');

        let quote: Quote;
        try {
            quote = this._isUsable(this._quote, bet) && !this._quoteInFlight
                ? this._quote!
                : await this._fetchQuote(bet);
        } catch (error) {
            this._onRequestFailed(error);
            return;
        }

        this._quotedMultiplier = quote.multiplier;
        try {
            const round = await this._api.placeRound(bet, pick, quote.quoteId);
            if (this._state !== 'requesting') return; // a welcome got here first and took over
            this._present(round, false);
        } catch (error) {
            if (this._state !== 'requesting') return;
            this._onPlaceFailed(error as Error);
        }
    }

    /** The scene finished showing the round (coin landed, win claimed): settle it with the server. */
    public async presentationDone(roundId: string): Promise<void> {
        if (this._state !== 'presenting' || this._round?.id !== roundId) return;
        this._setState('acknowledging');
        await this._ack(roundId);
    }

    /** "Play here": take the session back from the other tab / device. */
    public takeOver(): void {
        this._setConnection('connecting');
        this._session.start().catch(() => { /* 'failed' / 'replaced' events tell the scene */ });
    }

    /** "Retry" after the connection gave up. */
    public retry(): void {
        this.takeOver();
    }

    // ---------------------------------------------------------------- server events

    /** Every (re)connection: welcome is the truth about balance and the open round. */
    private _onReady = (welcome: CoinFlipWelcome, _info: ReadyInfo): void => {
        this._setConnection('ready');
        const open = welcome.openRound;
        const mine = this._round;

        switch (this._state) {
            case 'presenting':
                // Already on screen. If the server no longer has it open, it was settled elsewhere.
                break;
            case 'acknowledging':
                if (open && mine && open.id === mine.id) {
                    this._ack(mine.id); // our ack may not have arrived: send it again (idempotent)
                } else if (mine) {
                    this._settle(mine, welcome.balance); // the ack went through, its reply was lost
                }
                break;
            case 'requesting':
            case 'recovering':
                if (open) {
                    this._present(open, true);
                } else {
                    // The place_round we lost never created a round: the bet was not taken.
                    this._round = null;
                    this.emit('abort');
                    this.emit('notice', { kind: 'bet_not_placed' });
                    this._setState('idle');
                }
                break;
            default:
                if (open) this._present(open, true); // reload / reconnect with a round in the air
                else this._setState('idle');
        }
        // Quotes don't survive a reconnect reliably: ask again for the current bet.
        if (this._state === 'idle' || !this._quote) this._requestQuote(false);
    };

    private _onConnectionLost = (): void => {
        this._setConnection('reconnecting');
        // A request in flight now has an unknown outcome; welcome will tell.
        if (this._state === 'requesting') this._setState('recovering');
    };

    private _onReconnecting = (): void => {
        this._setConnection('reconnecting');
    };

    private _onReplaced = (): void => {
        this._setConnection('replaced');
    };

    private _onFailed = (): void => {
        this._setConnection('failed');
    };

    private _onQuoteChanged = (changed: Quote): void => {
        if (!this._quote || changed.quoteId !== this._quote.quoteId) return;
        this._quote = { ...this._quote, multiplier: changed.multiplier };
        this.emit('quote', this._quote);
        this.emit('notice', { kind: 'multiplier_updated', multiplier: changed.multiplier });
    };

    // ---------------------------------------------------------------- round steps

    private _present(round: Round, recovered: boolean): void {
        // The round consumed the quote it was placed with (ours, if it was for this bet).
        if (this._quote && this._quote.bet === round.bet) this._usedQuoteId = this._quote.quoteId;
        this._round = round;
        this._recovered = recovered;
        if (recovered) this._quotedMultiplier = null; // we don't know what was shown before the drop
        this._setState('presenting');
        this.emit('present', round, { recovered, quotedMultiplier: this._quotedMultiplier });
    }

    private async _ack(roundId: string): Promise<void> {
        try {
            const acked = await this._api.ackRound(roundId);
            if (this._state === 'acknowledging' && this._round?.id === roundId) this._settle(this._round, acked.balance);
        } catch (error) {
            // Lost, timed out, or not sent because we are reconnecting: the next welcome decides
            // (open round -> ack again, no open round -> it was settled).
            if (error instanceof RequestError && (error.outcomeUnknown || error.code === 'NOT_CONNECTED')) return;
            this.emit('notice', { kind: 'error', code: error instanceof RequestError ? error.code : 'UNKNOWN' });
        }
    }

    private _settle(round: Round, balance: number): void {
        this._round = null;
        this._setState('settled');
        this.emit('settled', round, balance);
        this._setState('idle');
        // Fresh quote for the next flip (the multiplier on screen stays until it arrives).
        if (!this._isUsable(this._quote, this._bet)) this._requestQuote(false);
    }

    private _onPlaceFailed(error: Error): void {
        if (error instanceof RequestError && error.code === 'ROUND_OPEN') {
            // A round we didn't know about is open (another tab, a lost reply): show it.
            this._api.getOpenRound().then(
                open => {
                    if (this._state !== 'requesting') return;
                    if (open) this._present(open, true);
                    else this._failRequest({ kind: 'error', code: 'ROUND_OPEN' });
                },
                lookupError => this._onRequestFailed(lookupError),
            );
            return;
        }
        this._onRequestFailed(error);
    }

    /** A request before / during place_round failed. Unknown outcome waits; a server refusal ends it. */
    private _onRequestFailed(error: unknown): void {
        if (error instanceof RequestError && error.outcomeUnknown) {
            this._setState('recovering'); // keep spinning; the next welcome says what happened
            return;
        }
        const code = error instanceof RequestError ? error.code : 'UNKNOWN';
        const notices: Record<string, Notice> = {
            INTERNAL: { kind: 'flip_failed' },
            INSUFFICIENT_BALANCE: { kind: 'insufficient_balance' },
            INVALID_BET: { kind: 'invalid_bet' },
            QUOTE_EXPIRED: { kind: 'quote_expired' },
        };
        this._failRequest(notices[code] ?? { kind: 'error', code });
        if (code === 'QUOTE_EXPIRED') this._requestQuote(false);
    }

    private _failRequest(notice: Notice): void {
        this._round = null;
        this.emit('abort');
        this.emit('notice', notice);
        this._setState('idle');
    }

    // ---------------------------------------------------------------- quotes

    /**
     * Asks for the current bet's multiplier. `clearDisplay`: show "x—" meanwhile (the bet changed);
     * false keeps the current number on screen while a same-bet quote is refreshed.
     */
    private async _requestQuote(clearDisplay: boolean = true): Promise<void> {
        const request = ++this._quoteRequest;
        const bet = this._bet;
        if (clearDisplay || this._quote?.bet !== bet) {
            this._quote = null;
            this.emit('quote', null);
        }
        if (!this._session.isReady) return; // asked again on the next welcome
        try {
            const quote = await this._fetchQuote(bet);
            if (request !== this._quoteRequest) return; // the bet changed meanwhile
            this._quote = quote;
            this.emit('quote', quote);
        } catch (error) {
            if (request !== this._quoteRequest) return;
            if (error instanceof RequestError && error.fromServer) {
                this.emit('notice', error.code === 'INVALID_BET' ? { kind: 'invalid_bet' } : { kind: 'error', code: error.code });
            }
            // Connection problems: the next welcome asks again.
        }
    }

    /** A quote we can place a round with: for this bet, not used, not about to expire. */
    private _isUsable(quote: Quote | null, bet: number): boolean {
        return !!quote && quote.bet === bet && quote.quoteId !== this._usedQuoteId && quote.expiresAt > Date.now() + 2000;
    }

    private _fetchQuote(bet: number): Promise<Quote> {
        if (this._quoteInFlight && this._quoteInFlight.bet === bet) return this._quoteInFlight.promise;
        const promise = this._api.getQuote(bet).then(quote => {
            if (bet === this._bet) {
                this._quote = quote;
                this.emit('quote', quote);
            }
            return quote;
        });
        const flight = { bet, promise };
        this._quoteInFlight = flight;
        const clear = () => { if (this._quoteInFlight === flight) this._quoteInFlight = null; };
        promise.then(clear, clear);
        return promise;
    }

    // ---------------------------------------------------------------- helpers

    private _setState(state: RoundState): void {
        if (state === this._state) return;
        const old = this._state;
        this._state = state;
        this.emit('state', state, old);
    }

    private _setConnection(status: ConnectionStatus): void {
        if (status === this._connection) return;
        this._connection = status;
        this.emit('connection', status);
    }
}
