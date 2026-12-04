import TypedEmitter from '../../utils/TypedEmitter';
import GameSession, { GameSessionOptions, RequestError } from '../../core/GameSession';
import { NetworkConfig } from '../../types/network';
import { ServerMessageBase } from '../../types/protocol';
import {
    CoinFlipWelcome, CoinSide, Round, Quote, BalanceReply, QuoteReply, OpenRoundReply,
    RoundReply, AckedReply, BalanceChangedPush, QuoteChangedPush, CoinFlipErrorCode,
} from '../../types/coinflip';
import networkConfig from '../../data/network.json';

export type CoinFlipSession = GameSession<CoinFlipWelcome>;
export type CoinFlipRequestError = RequestError<CoinFlipErrorCode>;

/** Where a balance came from. Every one of them is a number the server sent. */
export type BalanceSource = 'welcome' | 'balance' | 'balance_changed' | 'acked';

export type CoinFlipEvents = {
    /** The server reported a balance. The game decides when to show it (e.g. after the coin lands). */
    balance: [balance: number, source: BalanceSource],
    /** The server moved the tiers while idle: a quote we hold has a new multiplier. */
    quoteChanged: [quote: Quote],
};

/**
 * What the game needs from "the server", whoever provides it: CoinFlipApi (the real WebSocket) or,
 * until that is wired into the scene, DemoCoinFlipBackend. Same calls, same reply shapes, same
 * balance events and the same RequestError codes, so swapping one for the other is one line.
 */
export interface CoinFlipBackend {
    /** Last balance the server sent, or null before the first one. */
    readonly balance: number | null;
    getBalance(): Promise<number>;
    getQuote(bet: number): Promise<Quote>;
    getOpenRound(): Promise<Round | null>;
    placeRound(bet: number, pick: CoinSide, quoteId: string): Promise<Round>;
    ackRound(roundId: string): Promise<{ roundId: string, balance: number, alreadyAcked: boolean }>;
    on<K extends keyof CoinFlipEvents>(event: K, listener: (...args: CoinFlipEvents[K]) => void): void;
    off<K extends keyof CoinFlipEvents>(event: K, listener: (...args: CoinFlipEvents[K]) => void): void;
}

export function createCoinFlipSession(config: NetworkConfig = networkConfig as NetworkConfig, options?: GameSessionOptions): CoinFlipSession {
    return new GameSession<CoinFlipWelcome>(config, options);
}

/**
 * Typed coin flip calls on top of a GameSession.
 *
 * It carries data, it does not decide anything: no outcome, multiplier, payout or balance is
 * computed here. Replies are checked for shape (a reply we can't read is an error, never a guess),
 * and the last balance the server sent is kept, with the source it came from.
 *
 * Retrying is the caller's call (RoundController): a place_round that failed with
 * TIMEOUT / CONNECTION_LOST may have been applied, so it must not be sent again blindly.
 */
export default class CoinFlipApi extends TypedEmitter<CoinFlipEvents> implements CoinFlipBackend {
    public readonly session: CoinFlipSession;
    private _balance: number | null = null;

    constructor(session: CoinFlipSession) {
        super();
        this.session = session;
        session.on('ready', this._onReady);
        session.on('push', this._onPush);
        if (session.welcome) this._setBalance(session.welcome.balance, 'welcome');
    }

    /** Last balance the server sent, or null before the first welcome. */
    public get balance(): number | null {
        return this._balance;
    }

    public dispose(): void {
        this.session.off('ready', this._onReady);
        this.session.off('push', this._onPush);
        this.removeAllListeners();
    }

    // ---------------------------------------------------------------- requests

    public async getBalance(): Promise<number> {
        const reply = await this.session.request<BalanceReply>({ type: 'get_balance' });
        CoinFlipApi._expect(reply, 'balance');
        CoinFlipApi._check(CoinFlipApi._isMoney(reply.balance), 'balance', reply);
        this._setBalance(reply.balance, 'balance');
        return reply.balance;
    }

    public async getQuote(bet: number): Promise<Quote> {
        const reply = await this.session.request<QuoteReply>({ type: 'get_quote', bet });
        CoinFlipApi._expect(reply, 'quote');
        const quote = CoinFlipApi._toQuote(reply);
        CoinFlipApi._check(quote !== null, 'quote', reply);
        return quote!;
    }

    public async getOpenRound(): Promise<Round | null> {
        const reply = await this.session.request<OpenRoundReply>({ type: 'get_open_round' });
        CoinFlipApi._expect(reply, 'open_round');
        CoinFlipApi._check(reply.round === null || CoinFlipApi.isRound(reply.round), 'open_round', reply);
        return reply.round;
    }

    /**
     * Places a bet. Resolves with the round the server decided (result, applied multiplier, payout).
     * Rejects with RequestError:
     *  - fromServer (INVALID_BET, QUOTE_EXPIRED, ROUND_OPEN, INSUFFICIENT_BALANCE, INTERNAL): no round was created.
     *  - outcomeUnknown (TIMEOUT, CONNECTION_LOST): maybe created. Check welcome.openRound / getOpenRound().
     */
    public async placeRound(bet: number, pick: CoinSide, quoteId: string): Promise<Round> {
        const reply = await this.session.request<RoundReply>({ type: 'place_round', bet, pick, quoteId });
        CoinFlipApi._expect(reply, 'round');
        CoinFlipApi._check(CoinFlipApi.isRound(reply.round), 'round', reply);
        return reply.round;
    }

    /**
     * Settles a round (the server credits the payout here). Idempotent from the caller's side:
     * if the ack is refused because the round is no longer open (our first ack went through but the
     * reply was lost in a drop), it checks with the server and reports success with the server balance.
     */
    public async ackRound(roundId: string): Promise<{ roundId: string, balance: number, alreadyAcked: boolean }> {
        try {
            const reply = await this.session.request<AckedReply>({ type: 'ack_round', roundId });
            CoinFlipApi._expect(reply, 'acked');
            CoinFlipApi._check(reply.roundId === roundId && CoinFlipApi._isMoney(reply.balance), 'acked', reply);
            this._setBalance(reply.balance, 'acked');
            return { roundId, balance: reply.balance, alreadyAcked: false };
        } catch (error) {
            if (!(error instanceof RequestError && error.fromServer)) throw error;
            const open = await this.getOpenRound();
            if (open && open.id === roundId) throw error; // really refused, the round is still open
            const balance = await this.getBalance();
            return { roundId, balance, alreadyAcked: true };
        }
    }

    // ---------------------------------------------------------------- server events

    private _onReady = (welcome: CoinFlipWelcome): void => {
        if (CoinFlipApi._isMoney(welcome.balance)) {
            this._setBalance(welcome.balance, 'welcome');
        } else {
            console.error('[CoinFlipApi] welcome without a valid balance:', welcome);
        }
    };

    private _onPush = (message: ServerMessageBase & Record<string, unknown>): void => {
        if (message.type === 'balance_changed') {
            const push = message as unknown as BalanceChangedPush;
            if (CoinFlipApi._isMoney(push.balance)) this._setBalance(push.balance, 'balance_changed');
        } else if (message.type === 'quote_changed') {
            const push = message as unknown as QuoteChangedPush;
            if (typeof push.quoteId === 'string' && typeof push.multiplier === 'number' && typeof push.bet === 'number') {
                // The push has no expiry: the quote keeps the one it had. Callers merge by quoteId.
                this.emit('quoteChanged', { quoteId: push.quoteId, bet: push.bet, multiplier: push.multiplier, expiresAt: NaN });
            }
        }
    };

    private _setBalance(balance: number, source: BalanceSource): void {
        this._balance = balance;
        this.emit('balance', balance, source);
    }

    // ---------------------------------------------------------------- validation

    /** Shape check only. Whatever the server says the result is, is the result. */
    public static isRound(value: unknown): value is Round {
        if (!value || typeof value !== 'object') return false;
        const r = value as Record<string, unknown>;
        const isSide = (side: unknown) => side === 'heads' || side === 'tails';
        return typeof r.id === 'string'
            && CoinFlipApi._isMoney(r.bet)
            && isSide(r.pick)
            && isSide(r.result)
            && typeof r.multiplier === 'number' && Number.isFinite(r.multiplier)
            && CoinFlipApi._isMoney(r.payout)
            && (r.state === 'open' || r.state === 'acked');
    }

    private static _toQuote(reply: QuoteReply): Quote | null {
        const expiresAt = Date.parse(reply.expiresAt);
        if (typeof reply.quoteId !== 'string' || typeof reply.multiplier !== 'number' || !Number.isFinite(reply.multiplier)
            || typeof reply.bet !== 'number' || Number.isNaN(expiresAt)) {
            return null;
        }
        return { quoteId: reply.quoteId, bet: reply.bet, multiplier: reply.multiplier, expiresAt };
    }

    private static _isMoney(value: unknown): value is number {
        return typeof value === 'number' && Number.isFinite(value) && value >= 0;
    }

    private static _expect(reply: ServerMessageBase, type: string): void {
        if (reply.type !== type) {
            throw new RequestError('INTERNAL', `Expected a "${type}" reply, got "${reply.type}"`, type, reply.reqId ?? null);
        }
    }

    private static _check(ok: boolean, type: string, reply: unknown): void {
        if (!ok) {
            console.error(`[CoinFlipApi] Malformed "${type}" reply:`, reply);
            throw new RequestError('INTERNAL', `Malformed "${type}" reply from the server`, type, null);
        }
    }
}
