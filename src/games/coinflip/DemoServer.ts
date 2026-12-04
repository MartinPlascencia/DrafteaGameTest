import TypedEmitter from '../../utils/TypedEmitter';
import { RequestError } from '../../core/GameSession';
import { CoinFlipBackend, CoinFlipEvents } from './CoinFlipApi';
import { CoinSide, Quote, Round } from '../../types/coinflip';
import demoQuoteTiers from '../../data/demoQuoteTiers.json';

/** Same starting balance as the mock server's default fixture. */
const DEMO_STARTING_BALANCE = 1000;

/** Fake network delays, in ms: [min, max]. */
const LATENCY = {
    quick: [60, 160],
    placeRound: [600, 1400],
};

/**
 * TEMPORARY stand-in for the server, only so the game can be played before the WebSocket is wired.
 * It implements CoinFlipBackend exactly like CoinFlipApi does: replace
 * `new DemoCoinFlipBackend()` with the real CoinFlipApi in MainScene, then delete this file and
 * data/demoQuoteTiers.json.
 *
 * It mimics the mock server's rules so the game is built against them: the bet is taken when the
 * round is placed (balance_changed), the payout is credited when the round is acked, one open round
 * at a time (ROUND_OPEN), INSUFFICIENT_BALANCE, quotes by tier, money in integer cents.
 *
 * The real client must never decide a result or compute a multiplier, payout or balance: on the
 * real server all of that happens server-side.
 */
export default class DemoCoinFlipBackend extends TypedEmitter<CoinFlipEvents> implements CoinFlipBackend {
    private _balanceCents: number = DEMO_STARTING_BALANCE * 100;
    private _balance: number | null = null;
    private _openRound: Round | null = null;
    private _roundCount: number = 0;

    public get balance(): number | null {
        return this._balance;
    }

    public async getBalance(): Promise<number> {
        await this._delay(LATENCY.quick);
        return this._report('balance');
    }

    public async getQuote(bet: number): Promise<Quote> {
        this._checkBet(bet, 'get_quote');
        await this._delay(LATENCY.quick);
        return { quoteId: `demo-q${bet}`, bet, multiplier: this._multiplierFor(bet), expiresAt: Date.now() + 30_000 };
    }

    public async getOpenRound(): Promise<Round | null> {
        await this._delay(LATENCY.quick);
        return this._openRound;
    }

    public async placeRound(bet: number, pick: CoinSide, quoteId: string): Promise<Round> {
        this._checkBet(bet, 'place_round');
        await this._delay(LATENCY.placeRound);
        if (this._openRound) {
            throw new RequestError('ROUND_OPEN', `round ${this._openRound.id} is still open; ack it first`, 'place_round');
        }
        if (quoteId !== `demo-q${bet}`) {
            throw new RequestError('QUOTE_EXPIRED', 'quote is unknown, expired, or for a different bet', 'place_round');
        }
        if (bet * 100 > this._balanceCents) {
            throw new RequestError('INSUFFICIENT_BALANCE', `bet ${bet} exceeds balance ${this._balanceCents / 100}`, 'place_round');
        }

        const result: CoinSide = Math.random() < 0.5 ? 'heads' : 'tails';
        const multiplier = this._multiplierFor(bet);
        const payoutCents = result === pick ? Math.round(bet * multiplier * 100) : 0;
        this._balanceCents -= bet * 100;
        this._roundCount++;
        const round: Round = {
            id: `demo-r${this._roundCount}`, bet, pick, result, multiplier,
            payout: payoutCents / 100, state: 'open', createdAt: new Date().toISOString(),
        };
        this._openRound = round;
        this._report('balance_changed');
        return round;
    }

    public async ackRound(roundId: string): Promise<{ roundId: string, balance: number, alreadyAcked: boolean }> {
        await this._delay(LATENCY.quick);
        if (!this._openRound || this._openRound.id !== roundId) {
            return { roundId, balance: this._report('balance'), alreadyAcked: true };
        }
        this._balanceCents += Math.round(this._openRound.payout * 100);
        this._openRound = null;
        return { roundId, balance: this._report('acked'), alreadyAcked: false };
    }

    private _report(source: 'balance' | 'balance_changed' | 'acked'): number {
        this._balance = this._balanceCents / 100;
        this.emit('balance', this._balance, source);
        return this._balance;
    }

    private _multiplierFor(bet: number): number {
        const tier = demoQuoteTiers.tiers.find(t => t.upTo === null || bet <= t.upTo);
        return tier?.multiplier ?? 0;
    }

    private _checkBet(bet: number, type: string): void {
        if (!Number.isInteger(bet) || bet < 1 || bet > 5000) {
            throw new RequestError('INVALID_BET', 'bet must be an integer between 1 and 5000', type);
        }
    }

    private _delay([min, max]: number[]): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, min + Math.random() * (max - min)));
    }
}
