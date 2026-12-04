/**
 * Shape of src/data/network.json.
 *
 * server.* and session.userId can also be overridden from the page URL, handy for testing:
 *   http://localhost:5173/?wsHost=192.168.0.10&wsPort=9000&wsProtocol=wss&userId=ana
 */
type ServerConfig = {
    /** 'ws' or 'wss' (use 'wss' when the page is served over https). */
    protocol: 'ws' | 'wss',
    /** Server host. Empty string = same host as the page (window.location.hostname). */
    host: string,
    /** Server port. 0 or null = no port in the URL (default 80/443). */
    port: number | null,
    /** Path on the server. {gameId} is replaced by session.gameId. */
    path: string,
}

type SessionConfig = {
    gameId: string,
    /** Player id sent in the URL. Placeholder for real auth (see DECISIONS.md). */
    userId: string,
    clientVersion: string,
    /** Keep the sessionId in sessionStorage so a page reload resumes the same session. */
    persistSession: boolean,
    /**
     * A request with no reply after this long, on a socket that is still open, means the connection
     * is not trustworthy: the request fails with TIMEOUT and the socket is reconnected, so welcome
     * tells us what really happened. Must be well above the server's injected 2 s delay.
     */
    requestTimeoutMs: number,
    /** After this long without a reply the session emits REQUEST_SLOW (show a spinner, not an error). */
    slowRequestMs: number,
}

type HeartbeatConfig = {
    /** A ping is sent this often while the session is ready. The server sends no heartbeat of its own. */
    intervalMs: number,
    /** No message at all from the server for this long after a ping = connection dead, reconnect. */
    timeoutMs: number,
}

type TransportConfig = {
    /** How long to wait for a socket to open before giving up on that attempt. */
    connectTimeoutMs: number,
    reconnect: {
        /** Reconnect automatically when the connection drops (not after disconnect()). */
        enabled: boolean,
        /** Attempts before giving up. 0 = retry forever. */
        maxAttempts: number,
        initialDelayMs: number,
        maxDelayMs: number,
        /** Each delay is the previous one times this factor (exponential backoff). */
        backoffFactor: number,
    },
}

type NetworkConfig = {
    server: ServerConfig,
    session: SessionConfig,
    heartbeat: HeartbeatConfig,
    transport: TransportConfig,
    /** Logs every frame and state change to the console. */
    debug: boolean,
}

type TransportState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

type CloseInfo = {
    code: number,
    reason: string,
    wasClean: boolean,
    /** True if the transport is going to try to reconnect. */
    willReconnect: boolean,
}

export { ServerConfig, SessionConfig, HeartbeatConfig, TransportConfig, NetworkConfig, TransportState, CloseInfo }
