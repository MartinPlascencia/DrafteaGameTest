/**
 * The parts of the server contract every game shares: the reqId envelope, the hello/welcome
 * handshake, ping/pong, errors and session_replaced. Game-specific messages live in their own
 * file (types/coinflip.d.ts) and extend these.
 */

/** Every client message: { reqId, type, ...fields }. GameSession adds the reqId. */
type ClientMessageBase = { reqId: string, type: string };

/** Any message from the server. Replies carry the reqId of their request; pushes carry none. */
type ServerMessageBase = { type: string, reqId?: string };

/** The reply to hello. Games add their own fields (balance, openRound...). */
type WelcomeBase = {
    reqId: string,
    type: 'welcome',
    sessionId: string,
    gameId: string,
    userId: string,
    /** True if the server resumed the session we asked for, false if it started a new one. */
    resumed: boolean,
};

/** Error codes the platform itself can return. Games widen this with their own. */
type ErrorReply<Code extends string = string> = {
    reqId?: string,
    type: 'error',
    code: Code,
    message: string,
};

type PongReply = { reqId: string, type: 'pong' };

type SessionReplacedPush = { type: 'session_replaced' };

/**
 * Why a request failed.
 *  - Server codes (INVALID_BET, ROUND_OPEN, INTERNAL...): the server answered and decided.
 *  - NOT_CONNECTED: never sent, the session was not ready.
 *  - TIMEOUT / CONNECTION_LOST: sent, but we don't know whether the server acted on it.
 *    Never assume either way: wait for the next welcome (or ask the server) to find out.
 *  - SESSION_REPLACED: another tab or device took over this session.
 *  - CLOSED: the session was stopped on purpose.
 */
type ClientErrorCode = 'NOT_CONNECTED' | 'TIMEOUT' | 'CONNECTION_LOST' | 'SESSION_REPLACED' | 'CLOSED';

type SessionState =
    | 'idle'           // never started
    | 'connecting'     // opening the socket
    | 'handshaking'    // socket open, hello sent, waiting for welcome
    | 'ready'          // welcome received, requests allowed
    | 'reconnecting'   // lost the connection, will retry with the saved sessionId
    | 'replaced'       // another connection took over (session_replaced / 4009), no auto reconnect
    | 'failed'         // gave up reconnecting, or the server refused us (bad game, missing user)
    | 'closed';        // stop() was called

export {
    ClientMessageBase, ServerMessageBase, WelcomeBase, ErrorReply, PongReply,
    SessionReplacedPush, ClientErrorCode, SessionState,
}
