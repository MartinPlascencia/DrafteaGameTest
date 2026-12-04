/**
 * Coin flip messages, as defined by the challenge contract and the mock server (src/protocol.ts).
 * Only types: the client never computes an outcome, a multiplier or a balance from these.
 */
import { WelcomeBase, ErrorReply } from './protocol';

type CoinSide = 'heads' | 'tails';

type CoinFlipErrorCode = 'INVALID_BET' | 'QUOTE_EXPIRED' | 'ROUND_OPEN' | 'INSUFFICIENT_BALANCE' | 'INTERNAL';

type Round = {
    id: string,
    bet: number,
    pick: CoinSide,
    /** What the server decided. The coin must land on this. */
    result: CoinSide,
    /** The multiplier the server applied (can differ from the one quoted). */
    multiplier: number,
    /** bet * multiplier on a win, 0 on a loss, computed by the server. */
    payout: number,
    state: 'open' | 'acked',
    createdAt?: string,
};

// ---- client -> server (GameSession adds reqId)

type CoinFlipRequest =
    | { type: 'get_balance' }
    | { type: 'get_quote', bet: number }
    | { type: 'get_open_round' }
    | { type: 'place_round', bet: number, pick: CoinSide, quoteId: string }
    | { type: 'ack_round', roundId: string };

// ---- server -> client replies

type CoinFlipWelcome = WelcomeBase & {
    gameId: 'coinflip',
    balance: number,
    /** A round the server already decided but we have not acked: play it back. */
    openRound: Round | null,
};

type BalanceReply = { reqId: string, type: 'balance', balance: number };
type QuoteReply = { reqId: string, type: 'quote', quoteId: string, bet: number, multiplier: number, expiresAt: string };
type OpenRoundReply = { reqId: string, type: 'open_round', round: Round | null };
type RoundReply = { reqId: string, type: 'round', round: Round };
type AckedReply = { reqId: string, type: 'acked', roundId: string, balance: number };
type CoinFlipError = ErrorReply<CoinFlipErrorCode>;

// ---- server -> client pushes (no reqId)

type BalanceChangedPush = { type: 'balance_changed', balance: number };
/** Tiers moved while idle: same quoteId, new multiplier. */
type QuoteChangedPush = { type: 'quote_changed', quoteId: string, bet: number, multiplier: number };

/** A quote as the game uses it. */
type Quote = {
    quoteId: string,
    bet: number,
    multiplier: number,
    /** Epoch ms, parsed from the server's expiresAt. */
    expiresAt: number,
};

export {
    CoinSide, CoinFlipErrorCode, Round, CoinFlipRequest, CoinFlipWelcome, BalanceReply, QuoteReply,
    OpenRoundReply, RoundReply, AckedReply, CoinFlipError, BalanceChangedPush, QuoteChangedPush, Quote,
}
