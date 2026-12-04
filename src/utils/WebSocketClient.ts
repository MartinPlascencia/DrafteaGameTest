import TypedEmitter from './TypedEmitter';
import { TransportConfig, TransportState, CloseInfo } from '../types/network';

export type TransportEvents = {
    open: [],
    /** A parsed JSON object from the server. */
    message: [data: Record<string, unknown>],
    /** Text that is not a JSON object, or binary data. */
    raw: [data: unknown],
    close: [info: CloseInfo],
    error: [event: Event],
    reconnecting: [info: { attempt: number, delayMs: number }],
    reconnectFailed: [],
    state: [state: TransportState, old: TransportState],
};

/**
 * Generic WebSocket transport: open, reconnect with backoff, send and receive JSON.
 * It knows nothing about the game protocol (no reqId, no hello, no ping): GameSession builds that
 * on top of it, so another game, or another server contract, can reuse this file as is.
 *
 *   const transport = new WebSocketClient(config.transport, () => buildUrl());
 *   transport.on('message', data => ...);
 *   transport.connect();
 *
 * The URL comes from a function, called on every attempt, so a reconnect can carry new
 * query parameters (the sessionId from the last welcome).
 *
 * Uses plain timers on purpose (not gsap): Game.pause() pauses gsap when the tab is hidden,
 * but the connection has to keep running.
 */
export default class WebSocketClient extends TypedEmitter<TransportEvents> {
    /** Close codes the client uses itself (4900+ so they never clash with server codes). */
    public static readonly CODE_CONNECT_TIMEOUT = 4900;
    public static readonly CODE_RECONNECT = 4901;

    private _config: TransportConfig;
    private _getUrl: () => string;
    private _debug: boolean;
    private _socket: WebSocket | null = null;
    private _state: TransportState = 'idle';
    /** True after disconnect(): no auto reconnect until connect() is called again. */
    private _manualClose: boolean = false;
    private _reconnectAttempt: number = 0;
    private _connectTimer: ReturnType<typeof setTimeout> | null = null;
    private _reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    /**
     * Decides, from the close code, whether a drop is worth reconnecting.
     * GameSession sets it to refuse codes like 4009 (session replaced).
     */
    public shouldReconnect: (code: number, reason: string) => boolean = () => true;

    constructor(config: TransportConfig, getUrl: () => string, debug: boolean = false) {
        super();
        this._config = JSON.parse(JSON.stringify(config));
        this._getUrl = getUrl;
        this._debug = debug;
    }

    // ---------------------------------------------------------------- config

    /** Changes the transport settings (applies to the next attempt). */
    public configure(overrides: Partial<TransportConfig>): void {
        this._config = {
            ...this._config,
            ...overrides,
            reconnect: { ...this._config.reconnect, ...overrides.reconnect },
        };
    }

    public get config(): Readonly<TransportConfig> {
        return this._config;
    }

    public get url(): string {
        return this._getUrl();
    }

    public get state(): TransportState {
        return this._state;
    }

    public get isOpen(): boolean {
        return this._state === 'open';
    }

    // ---------------------------------------------------------------- connection

    /** Starts connecting (no-op if already open or on its way). Listen to 'open' to know when it is up. */
    public connect(): void {
        this._manualClose = false;
        if (this._state === 'idle' || this._state === 'closed') {
            this._reconnectAttempt = 0;
            this._openSocket();
        }
    }

    /** Closes on purpose: no reconnect. */
    public disconnect(code: number = 1000, reason: string = 'Client disconnect'): void {
        this._manualClose = true;
        this._clearTimers();
        const socket = this._socket;
        this._socket = null;
        if (socket) {
            this._detachSocket(socket);
            if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
                socket.close(code, reason);
            }
            this.emit('close', { code, reason, wasClean: true, willReconnect: false });
        }
        this._setState('closed');
    }

    /**
     * Drops the current socket and reconnects (the caller decided the connection is dead:
     * heartbeat or request timeout). Goes through the normal close path, so listeners see a close.
     */
    public reconnectNow(reason: string): void {
        if (this._manualClose) return;
        const socket = this._socket;
        if (socket) {
            this._detachSocket(socket);
            this._socket = null;
            try {
                socket.close(WebSocketClient.CODE_RECONNECT, reason.slice(0, 120));
            } catch { /* already closing */ }
            this._handleClose({ code: WebSocketClient.CODE_RECONNECT, reason, wasClean: false });
        } else if (this._state === 'reconnecting') {
            this.retryNow();
        }
    }

    /** While waiting to reconnect, skips the rest of the backoff (e.g. the browser came back online). */
    public retryNow(): void {
        if (this._state !== 'reconnecting' || !this._reconnectTimer) return;
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
        this._openSocket();
    }

    // ---------------------------------------------------------------- sending

    /** Sends a JSON object. Returns false (and sends nothing) if the socket is not open: no queue on purpose. */
    public send(data: object): boolean {
        if (!this._socket || this._state !== 'open') return false;
        const text = JSON.stringify(data);
        this._socket.send(text);
        this._log('→', text);
        return true;
    }

    // ---------------------------------------------------------------- socket

    private _openSocket(): void {
        this._clearTimers();
        this._setState(this._reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
        const url = this._getUrl();
        this._log('connecting to', url);

        let socket: WebSocket;
        try {
            socket = new WebSocket(url);
        } catch (error) {
            // Invalid URL, blocked mixed content (ws:// from an https page)...
            console.error('[WebSocketClient] Could not create the socket:', error);
            this._handleClose({ code: 1006, reason: String(error), wasClean: false });
            return;
        }
        socket.binaryType = 'arraybuffer';
        this._socket = socket;

        socket.onopen = this._onOpen;
        socket.onmessage = this._onMessage;
        socket.onerror = this._onError;
        socket.onclose = this._onClose;

        this._connectTimer = setTimeout(() => {
            if (socket.readyState !== WebSocket.CONNECTING) return;
            console.warn(`[WebSocketClient] Connection timed out after ${this._config.connectTimeoutMs}ms.`);
            this._detachSocket(socket);
            this._socket = null;
            socket.close();
            this._handleClose({ code: WebSocketClient.CODE_CONNECT_TIMEOUT, reason: 'Connect timeout', wasClean: false });
        }, this._config.connectTimeoutMs);
    }

    private _onOpen = (): void => {
        this._clearConnectTimer();
        this._reconnectAttempt = 0;
        this._setState('open');
        this._log('open');
        this.emit('open');
    };

    private _onMessage = (event: MessageEvent): void => {
        if (typeof event.data !== 'string') {
            this.emit('raw', event.data);
            return;
        }
        this._log('←', event.data);
        let data: unknown;
        try {
            data = JSON.parse(event.data);
        } catch {
            this.emit('raw', event.data);
            return;
        }
        if (data && typeof data === 'object' && !Array.isArray(data)) {
            this.emit('message', data as Record<string, unknown>);
        } else {
            this.emit('raw', event.data);
        }
    };

    private _onError = (event: Event): void => {
        // The browser gives no details here on purpose; onclose normally comes right after.
        this._log('error', event);
        this.emit('error', event);

        // Failed while connecting (server down, refused...): handle it now instead of waiting
        // for a close event that some environments never send, or for the connect timeout.
        const socket = this._socket;
        if (socket && socket.readyState !== WebSocket.OPEN) {
            this._detachSocket(socket);
            this._socket = null;
            this._handleClose({ code: 1006, reason: 'Connection failed', wasClean: false });
        }
    };

    private _onClose = (event: CloseEvent): void => {
        if (this._socket) this._detachSocket(this._socket);
        this._socket = null;
        this._handleClose({ code: event.code, reason: event.reason, wasClean: event.wasClean });
    };

    private _handleClose(info: Omit<CloseInfo, 'willReconnect'>): void {
        this._socket = null;
        this._clearTimers();

        const { enabled, maxAttempts } = this._config.reconnect;
        const attemptsLeft = maxAttempts === 0 || this._reconnectAttempt < maxAttempts;
        const allowed = this.shouldReconnect(info.code, info.reason);
        const willReconnect = !this._manualClose && enabled && attemptsLeft && allowed;

        this._log('closed', info);
        this.emit('close', { ...info, willReconnect });

        if (willReconnect) {
            this._scheduleReconnect();
            return;
        }

        this._setState('closed');
        if (!this._manualClose && enabled && allowed) {
            console.warn(`[WebSocketClient] Gave up after ${this._reconnectAttempt} reconnect attempts.`);
            this.emit('reconnectFailed');
        }
    }

    private _scheduleReconnect(): void {
        const { initialDelayMs, maxDelayMs, backoffFactor } = this._config.reconnect;
        this._reconnectAttempt++;
        const base = Math.min(initialDelayMs * Math.pow(backoffFactor, this._reconnectAttempt - 1), maxDelayMs);
        // Up to 20% random jitter, so many clients dropped together don't reconnect in lockstep.
        const delayMs = Math.round(base * (0.8 + Math.random() * 0.2));

        this._setState('reconnecting');
        this._log(`reconnect #${this._reconnectAttempt} in ${delayMs}ms`);
        this.emit('reconnecting', { attempt: this._reconnectAttempt, delayMs });

        this._reconnectTimer = setTimeout(() => {
            this._reconnectTimer = null;
            this._openSocket();
        }, delayMs);
    }

    /** Removes our handlers so a socket we dropped can't fire events later. */
    private _detachSocket(socket: WebSocket): void {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
    }

    // ---------------------------------------------------------------- helpers

    private _setState(state: TransportState): void {
        if (state === this._state) return;
        const old = this._state;
        this._state = state;
        this.emit('state', state, old);
    }

    private _clearConnectTimer(): void {
        if (this._connectTimer) clearTimeout(this._connectTimer);
        this._connectTimer = null;
    }

    private _clearTimers(): void {
        this._clearConnectTimer();
        if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
    }

    private _log(...args: unknown[]): void {
        if (this._debug) console.log('[WebSocketClient]', ...args);
    }
}
