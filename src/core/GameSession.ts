import TypedEmitter from '../utils/TypedEmitter';
import WebSocketClient from '../utils/WebSocketClient';
import { NetworkConfig, CloseInfo } from '../types/network';
import {
    WelcomeBase, ErrorReply, ClientErrorCode, SessionState, ServerMessageBase,
} from '../types/protocol';

/** Close codes the server uses (mock server src/protocol.ts). */
export const SERVER_CLOSE = {
    MISSING_USER: 4001,
    HELLO_REQUIRED: 4002,
    UNKNOWN_GAME: 4004,
    SESSION_REPLACED: 4009,
} as const;

/** Reconnecting after these would fail the same way, or fight another tab. */
const NO_RECONNECT_CODES: ReadonlySet<number> = new Set(Object.values(SERVER_CLOSE));

const CLIENT_ERROR_CODES: ReadonlySet<string> =
    new Set<ClientErrorCode>(['NOT_CONNECTED', 'TIMEOUT', 'CONNECTION_LOST', 'SESSION_REPLACED', 'CLOSED']);

/** Why a request failed. See ClientErrorCode in types/protocol.d.ts. */
export class RequestError<Code extends string = string> extends Error {
    constructor(
        public readonly code: Code | ClientErrorCode,
        message: string,
        public readonly requestType: string,
        public readonly reqId: string | null = null,
    ) {
        super(message);
        this.name = 'RequestError';
    }

    /** The server answered with an error: it decided, and nothing happened on its side. */
    public get fromServer(): boolean {
        return !CLIENT_ERROR_CODES.has(this.code);
    }

    /**
     * The request may or may not have been applied by the server. Never show a result or retry
     * blindly: wait for the next welcome (or ask the server) to know what really happened.
     */
    public get outcomeUnknown(): boolean {
        return this.code === 'TIMEOUT' || this.code === 'CONNECTION_LOST';
    }
}

export type ReadyInfo = {
    /** False on the very first welcome of this GameSession, true after any reconnect. */
    isReconnect: boolean,
    /** The server resumed our previous session (same balance, same open round). */
    resumed: boolean,
};

export type SessionEvents<TWelcome> = {
    state: [state: SessionState, old: SessionState],
    /** A welcome arrived: first connect, reconnect or reload. Rebuild the game state from it. */
    ready: [welcome: TWelcome, info: ReadyInfo],
    /** We asked to resume a session but the server started a new one (expired, unknown). */
    sessionReset: [welcome: TWelcome, previousSessionId: string],
    /** The socket closed while ready or handshaking. Requests in flight failed with CONNECTION_LOST. */
    connectionLost: [info: CloseInfo],
    reconnecting: [info: { attempt: number, delayMs: number }],
    /** Another tab or device took over. No auto reconnect: call start() to take it back. */
    replaced: [],
    /** Gave up (retries exhausted or the server refused us). */
    failed: [reason: string],
    /** A request is taking longer than session.slowRequestMs (show "waiting", not an error). */
    requestSlow: [info: { reqId: string, type: string, elapsedMs: number }],
    /** A message without reqId (balance_changed, quote_changed...). */
    push: [message: ServerMessageBase & Record<string, unknown>],
    /**
     * A reply for a request that failed with CONNECTION_LOST (the server re-sent it after the
     * reconnect). Informational: the state from welcome is already authoritative.
     */
    orphanReply: [message: ServerMessageBase & Record<string, unknown>],
    /** An error with no reqId (the server could not read one of our messages). */
    protocolError: [error: ErrorReply],
    /** Round trip of each heartbeat ping, in ms. */
    latency: [rttMs: number],
};

type Pending = {
    type: string,
    resolve: (message: ServerMessageBase & Record<string, unknown>) => void,
    reject: (error: RequestError) => void,
    sentAt: number,
    timers: ReturnType<typeof setTimeout>[],
};

export type GameSessionOptions = {
    /** Where the sessionId is kept between reloads. Default: sessionStorage (if persistSession). null = nowhere. */
    storage?: Storage | null,
    /** URL query used for overrides. Default: window.location.search. */
    query?: string,
};

/** Message the caller passes to request(): the reqId is added here. */
export type OutgoingMessage = { type: string, reqId?: never } & Record<string, unknown>;

/**
 * One player session with one game server: the reusable layer between the transport and a game.
 *
 *  - Connects to /games/{gameId}?userId=..&sessionId=.. (sessionId from the last welcome, also
 *    kept in sessionStorage so a reload resumes the same session).
 *  - hello is always the first message; nothing else goes out until welcome arrives.
 *  - request() adds a reqId and resolves with the reply that echoes it. Duplicate replies are
 *    ignored, replies re-sent after a reconnect are reported as orphanReply.
 *  - Pings while ready (the server sends no heartbeat). No pong, or any reply missing for too
 *    long on an open socket, means the connection is not trustworthy: reconnect and let the
 *    next welcome say what really happened.
 *  - session_replaced / 4009: stop and stay stopped until start() is called again.
 *
 * Game specific messages go in a game API on top (games/coinflip/CoinFlipApi.ts).
 */
export default class GameSession<TWelcome extends WelcomeBase = WelcomeBase> extends TypedEmitter<SessionEvents<TWelcome>> {
    private _config: NetworkConfig;
    private _transport: WebSocketClient;
    private _storage: Storage | null;
    private _query: URLSearchParams;

    private _state: SessionState = 'idle';
    private _sessionId: string | null = null;
    private _welcome: TWelcome | null = null;
    private _everReady: boolean = false;
    private _stopping: boolean = false;

    private _reqPrefix: string = Math.random().toString(36).slice(2, 8);
    private _reqCounter: number = 0;
    private _pending: Map<string, Pending> = new Map();
    /** reqIds already answered: a second reply with one of them is a duplicate. */
    private _answered: Set<string> = new Set();
    /** reqIds that failed with CONNECTION_LOST: a reply with one of them was re-sent by the server. */
    private _orphaned: Set<string> = new Set();

    private _heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    private _pingInFlight: boolean = false;
    private _lastMessageAt: number = 0;

    private _startWaiters: { resolve: (welcome: TWelcome) => void, reject: (error: Error) => void }[] = [];

    constructor(config: NetworkConfig, options: GameSessionOptions = {}) {
        super();
        this._config = JSON.parse(JSON.stringify(config));
        this._query = new URLSearchParams(options.query ?? (typeof window !== 'undefined' ? window.location?.search ?? '' : ''));
        this._storage = options.storage !== undefined
            ? options.storage
            : (this._config.session.persistSession ? GameSession._defaultStorage() : null);
        this._sessionId = this._loadSessionId();

        this._transport = new WebSocketClient(this._config.transport, () => this.url, this._config.debug);
        this._transport.shouldReconnect = (code) => !NO_RECONNECT_CODES.has(code) && this._state !== 'replaced';
        this._transport.on('open', this._onOpen);
        this._transport.on('message', this._onMessage);
        this._transport.on('close', this._onClose);
        this._transport.on('reconnecting', this._onReconnecting);
    }

    // ---------------------------------------------------------------- getters

    public get state(): SessionState {
        return this._state;
    }

    public get isReady(): boolean {
        return this._state === 'ready';
    }

    public get gameId(): string {
        return this._config.session.gameId;
    }

    public get userId(): string {
        return this._query.get('userId') || this._config.session.userId;
    }

    /** From the last welcome (or storage, before the first one). */
    public get sessionId(): string | null {
        return this._sessionId;
    }

    /** The last welcome received, or null before the first one. */
    public get welcome(): TWelcome | null {
        return this._welcome;
    }

    public get transport(): WebSocketClient {
        return this._transport;
    }

    public get config(): Readonly<NetworkConfig> {
        return this._config;
    }

    /** The URL the next connection attempt uses: network.json + URL overrides + saved sessionId. */
    public get url(): string {
        const server = this._config.server;
        const q = this._query;
        const protocol = q.get('wsProtocol') || server.protocol;
        const pageHost = typeof window !== 'undefined' ? window.location?.hostname : '';
        const host = q.get('wsHost') || server.host || pageHost || 'localhost';
        const port = q.has('wsPort') ? Number(q.get('wsPort')) : server.port;
        let path = (q.get('wsPath') || server.path || '/').replace('{gameId}', encodeURIComponent(this.gameId));
        if (!path.startsWith('/')) path = `/${path}`;

        const params = new URLSearchParams({ userId: this.userId });
        if (this._sessionId) params.set('sessionId', this._sessionId);
        return `${protocol}://${host}${port ? `:${port}` : ''}${path}?${params.toString()}`;
    }

    // ---------------------------------------------------------------- lifecycle

    /**
     * Connects and does the hello/welcome handshake. Resolves with the first welcome.
     * Safe to call again: resolves at once when ready, or waits for the attempt in progress.
     * Also how you take the session back after 'replaced', or retry after 'failed'.
     */
    public start(): Promise<TWelcome> {
        if (this._state === 'ready' && this._welcome) return Promise.resolve(this._welcome);

        const promise = new Promise<TWelcome>((resolve, reject) => this._startWaiters.push({ resolve, reject }));
        if (['idle', 'closed', 'failed', 'replaced'].includes(this._state)) {
            this._stopping = false;
            this._addWindowListeners();
            this._setState('connecting');
            this._transport.connect();
        }
        return promise;
    }

    /** Closes on purpose. The sessionId stays saved, so a later start() resumes the session. */
    public stop(): void {
        this._stopping = true;
        this._stopHeartbeat();
        this._removeWindowListeners();
        this._failPending('CLOSED', 'Session stopped');
        this._transport.disconnect(1000, 'Client stop');
        this._setState('closed');
        this._rejectStartWaiters(new RequestError('CLOSED', 'Session stopped', 'hello'));
    }

    /** Forgets the saved sessionId: the next connection starts a new session (new balance on the mock). */
    public forgetSession(): void {
        this._sessionId = null;
        this._saveSessionId(null);
    }

    /** Drops the socket and reconnects, as if the network had failed. For tests and debugging. */
    public simulateDrop(): void {
        this._transport.reconnectNow('simulated by client');
    }

    // ---------------------------------------------------------------- requests

    /**
     * Sends { reqId, ...message } and resolves with the reply carrying the same reqId.
     * Rejects with RequestError: the server's error code, or NOT_CONNECTED / TIMEOUT /
     * CONNECTION_LOST / SESSION_REPLACED / CLOSED. Nothing is ever queued or retried here:
     * the caller decides, because retrying a bet is a game decision.
     */
    public request<TReply extends ServerMessageBase>(message: OutgoingMessage, options: { timeoutMs?: number } = {}): Promise<TReply> {
        if (this._state !== 'ready') {
            return Promise.reject(new RequestError('NOT_CONNECTED', `Not connected (${this._state})`, message.type));
        }
        return this._send(message, options.timeoutMs ?? this._config.session.requestTimeoutMs) as Promise<TReply>;
    }

    /** Pings the server and resolves with the round trip in ms. */
    public async ping(): Promise<number> {
        const start = performance.now();
        await this.request({ type: 'ping' }, { timeoutMs: this._config.heartbeat.timeoutMs });
        return Math.round(performance.now() - start);
    }

    private _send(message: OutgoingMessage, timeoutMs: number): Promise<ServerMessageBase & Record<string, unknown>> {
        const reqId = this._nextReqId();
        const type = message.type;
        return new Promise((resolve, reject) => {
            const pending: Pending = { type, resolve, reject, sentAt: performance.now(), timers: [] };
            this._pending.set(reqId, pending);

            if (type !== 'ping' && type !== 'hello') {
                pending.timers.push(setTimeout(() => {
                    this.emit('requestSlow', { reqId, type, elapsedMs: Math.round(performance.now() - pending.sentAt) });
                }, this._config.session.slowRequestMs));
            }
            pending.timers.push(setTimeout(() => this._onRequestTimeout(reqId), timeoutMs));

            if (!this._transport.send({ ...message, reqId })) {
                this._takePending(reqId);
                reject(new RequestError('NOT_CONNECTED', 'Socket is not open', type, reqId));
            }
        });
    }

    /**
     * No reply in time on a socket that still looks open. The server answers in order, so nothing
     * after this request has arrived either: the connection is not trustworthy. Fail the request
     * as TIMEOUT (outcome unknown) and reconnect, so the next welcome says what happened.
     */
    private _onRequestTimeout(reqId: string): void {
        const pending = this._takePending(reqId);
        if (!pending) return;
        this._orphaned.add(reqId);
        const ms = Math.round(performance.now() - pending.sentAt);
        console.warn(`[GameSession] "${pending.type}" (${reqId}) got no reply in ${ms}ms, reconnecting.`);
        pending.reject(new RequestError('TIMEOUT', `No reply to ${pending.type} after ${ms}ms`, pending.type, reqId));
        this._transport.reconnectNow(`${pending.type} timeout`);
    }

    private _takePending(reqId: string): Pending | undefined {
        const pending = this._pending.get(reqId);
        if (!pending) return undefined;
        this._pending.delete(reqId);
        pending.timers.forEach(timer => clearTimeout(timer));
        if (pending.type === 'ping') this._pingInFlight = false;
        return pending;
    }

    private _failPending(code: ClientErrorCode, message: string): void {
        [...this._pending.keys()].forEach(reqId => {
            const pending = this._takePending(reqId)!;
            if (code === 'CONNECTION_LOST' && pending.type !== 'hello' && pending.type !== 'ping') {
                this._orphaned.add(reqId);
            }
            pending.reject(new RequestError(code, `${pending.type}: ${message}`, pending.type, reqId));
        });
        GameSession._trim(this._orphaned, 100);
    }

    private _nextReqId(): string {
        this._reqCounter++;
        return `${this._reqPrefix}-${this._reqCounter}`;
    }

    // ---------------------------------------------------------------- transport events

    private _onOpen = (): void => {
        this._setState('handshaking');
        // hello must be the first message on every socket. It bypasses the 'ready' check.
        const hello = this._send(
            { type: 'hello', clientVersion: this._config.session.clientVersion },
            this._config.session.requestTimeoutMs,
        );
        hello.then(
            message => this._onWelcome(message as unknown as TWelcome),
            (error: RequestError) => {
                // TIMEOUT already reconnects; CONNECTION_LOST is handled by _onClose.
                if (error.fromServer) {
                    console.error('[GameSession] hello rejected:', error.code, error.message);
                    this._transport.reconnectNow('hello rejected');
                }
            },
        );
    };

    private _onMessage = (message: Record<string, unknown>): void => {
        this._lastMessageAt = performance.now();
        const type = message.type;
        if (typeof type !== 'string') {
            console.warn('[GameSession] Message without type, ignored:', message);
            return;
        }
        const typed = message as ServerMessageBase & Record<string, unknown>;
        const reqId = typeof message.reqId === 'string' ? message.reqId : null;

        if (reqId === null) {
            if (type === 'error') this.emit('protocolError', typed as unknown as ErrorReply);
            else if (type === 'session_replaced') this._onReplaced();
            else this.emit('push', typed);
            return;
        }

        const pending = this._takePending(reqId);
        if (pending) {
            this._remember(reqId);
            if (type === 'error') {
                const error = typed as unknown as ErrorReply;
                pending.reject(new RequestError(error.code, error.message, pending.type, reqId));
            } else {
                pending.resolve(typed);
            }
            return;
        }

        if (this._answered.has(reqId)) {
            this._log(`duplicate reply for ${reqId} (${type}), ignored`);
        } else if (this._orphaned.has(reqId)) {
            this._orphaned.delete(reqId);
            this._remember(reqId);
            this._log(`re-sent reply for ${reqId} (${type}) from a previous connection`);
            this.emit('orphanReply', typed);
        } else {
            console.warn(`[GameSession] Reply for unknown reqId ${reqId} (${type}), ignored.`);
        }
    };

    private _onWelcome(welcome: TWelcome): void {
        if (welcome.type !== 'welcome' || typeof welcome.sessionId !== 'string') {
            console.error('[GameSession] Expected welcome, got:', welcome);
            this._transport.reconnectNow('bad welcome');
            return;
        }
        const previous = this._sessionId;
        const isReconnect = this._everReady;
        this._everReady = true;
        this._sessionId = welcome.sessionId;
        this._saveSessionId(welcome.sessionId);
        this._welcome = welcome;
        this._setState('ready');
        this._startHeartbeat();

        if (previous && previous !== welcome.sessionId) {
            console.warn(`[GameSession] Could not resume ${previous}, the server started ${welcome.sessionId}.`);
            this.emit('sessionReset', welcome, previous);
        }
        this.emit('ready', welcome, { isReconnect, resumed: !!welcome.resumed });

        const waiters = this._startWaiters;
        this._startWaiters = [];
        waiters.forEach(waiter => waiter.resolve(welcome));
    }

    private _onClose = (info: CloseInfo): void => {
        this._stopHeartbeat();
        const wasLive = this._state === 'ready' || this._state === 'handshaking';

        if (this._stopping) return; // stop() handles its own state
        if (this._state === 'replaced') return;

        if (info.code === SERVER_CLOSE.SESSION_REPLACED) {
            this._onReplaced();
            return;
        }

        this._failPending('CONNECTION_LOST', `connection lost (${info.code}${info.reason ? ` ${info.reason}` : ''})`);
        if (wasLive) this.emit('connectionLost', info);

        if (info.willReconnect) {
            this._setState('reconnecting');
            return;
        }

        const reason = GameSession._closeReason(info);
        console.error(`[GameSession] Stopped: ${reason}`);
        this._setState('failed');
        this.emit('failed', reason);
        this._rejectStartWaiters(new RequestError('NOT_CONNECTED', reason, 'hello'));
    };

    private _onReconnecting = (info: { attempt: number, delayMs: number }): void => {
        if (this._state === 'replaced' || this._stopping) return;
        this._setState('reconnecting');
        this.emit('reconnecting', info);
    };

    private _onReplaced(): void {
        if (this._state === 'replaced') return;
        console.warn('[GameSession] Session replaced by another connection.');
        this._stopHeartbeat();
        this._setState('replaced');
        this._failPending('SESSION_REPLACED', 'session replaced by another connection');
        this._transport.disconnect(1000, 'Session replaced');
        this.emit('replaced');
        this._rejectStartWaiters(new RequestError('SESSION_REPLACED', 'Session replaced by another connection', 'hello'));
    }

    // ---------------------------------------------------------------- heartbeat

    private _startHeartbeat(): void {
        this._stopHeartbeat();
        this._heartbeatTimer = setInterval(() => this._heartbeat(), this._config.heartbeat.intervalMs);
    }

    private _stopHeartbeat(): void {
        if (this._heartbeatTimer) clearInterval(this._heartbeatTimer);
        this._heartbeatTimer = null;
    }

    /** One ping at a time. A missing pong times out through the normal request path and reconnects. */
    private _heartbeat(): void {
        if (this._state !== 'ready' || this._pingInFlight) return;
        this._pingInFlight = true;
        this.ping().then(
            rtt => this.emit('latency', rtt),
            () => { /* TIMEOUT reconnects; CONNECTION_LOST is handled by _onClose */ },
        );
    }

    // ---------------------------------------------------------------- window events

    /** Back from background: check the connection right away instead of waiting for the next ping. */
    private _onVisibility = (): void => {
        if (typeof document !== 'undefined' && !document.hidden) this._heartbeat();
    };

    /** The browser says the network is back: don't wait for the rest of the backoff. */
    private _onOnline = (): void => {
        this._transport.retryNow();
    };

    private _addWindowListeners(): void {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        window.addEventListener('online', this._onOnline);
        document.addEventListener('visibilitychange', this._onVisibility);
    }

    private _removeWindowListeners(): void {
        if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
        window.removeEventListener('online', this._onOnline);
        document.removeEventListener('visibilitychange', this._onVisibility);
    }

    // ---------------------------------------------------------------- storage

    private get _storageKey(): string {
        return `gameSession:${this.gameId}:${this.userId}`;
    }

    private _loadSessionId(): string | null {
        try {
            return this._storage?.getItem(this._storageKey) ?? null;
        } catch {
            return null;
        }
    }

    private _saveSessionId(sessionId: string | null): void {
        try {
            if (!this._storage) return;
            if (sessionId) this._storage.setItem(this._storageKey, sessionId);
            else this._storage.removeItem(this._storageKey);
        } catch { /* private mode, storage full...: a reload will just start a new session */ }
    }

    private static _defaultStorage(): Storage | null {
        try {
            return typeof window !== 'undefined' ? window.sessionStorage ?? null : null;
        } catch {
            return null;
        }
    }

    // ---------------------------------------------------------------- helpers

    private _remember(reqId: string): void {
        this._answered.add(reqId);
        GameSession._trim(this._answered, 200);
    }

    private _setState(state: SessionState): void {
        if (state === this._state) return;
        const old = this._state;
        this._state = state;
        this._log(`state ${old} -> ${state}`);
        this.emit('state', state, old);
    }

    private _rejectStartWaiters(error: Error): void {
        const waiters = this._startWaiters;
        this._startWaiters = [];
        waiters.forEach(waiter => waiter.reject(error));
    }

    private _log(...args: unknown[]): void {
        if (this._config.debug) console.log('[GameSession]', ...args);
    }

    private static _trim(set: Set<string>, max: number): void {
        while (set.size > max) set.delete(set.values().next().value as string);
    }

    private static _closeReason(info: CloseInfo): string {
        switch (info.code) {
            case SERVER_CLOSE.MISSING_USER: return 'the server needs a userId (4001 MISSING_USER)';
            case SERVER_CLOSE.HELLO_REQUIRED: return 'the server expected hello first (4002 HELLO_REQUIRED)';
            case SERVER_CLOSE.UNKNOWN_GAME: return 'unknown gameId (4004 UNKNOWN_GAME)';
            default: return `could not reconnect (last close ${info.code}${info.reason ? ` ${info.reason}` : ''})`;
        }
    }
}
