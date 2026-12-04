/**
 * Connection tests: GameSession + CoinFlipApi against the real mock server.
 *
 *   1. Start the mock server (challenge-coinflip): pnpm start           (faults on: what players get)
 *                                              or: pnpm start -- --faults off   (fully repeatable)
 *   2. npm run test:ws    (or open http://localhost:5173/test.html while `npm run dev` is running)
 *
 * Every test run uses a new userId, so it starts from the fixture balance with no open round.
 * URL options: ?wsHost= &wsPort= (server), ?debug=1 (log every frame).
 *
 * With faults on, replies can take 2 s, arrive twice, or fail with INTERNAL (place_round), and the
 * server drops the socket every ~3 minutes. The tests are written to pass through all of that;
 * only a drop landing in the middle of a test can still make that one test fail.
 */
import TestRunner, { assert, assertEqual, skip, wait, withTimeout } from './TestRunner';
import { RequestError, ReadyInfo } from '../core/GameSession';
import CoinFlipApi, { CoinFlipSession, createCoinFlipSession } from '../games/coinflip/CoinFlipApi';
import { NetworkConfig } from '../types/network';
import { CoinFlipWelcome, CoinSide, Round } from '../types/coinflip';
import networkConfig from '../data/network.json';

const params = new URLSearchParams(window.location.search);
const RUN_ID = Math.random().toString(36).slice(2, 8);
const USER_ID = params.get('userId') || `test-${RUN_ID}`;
const BET = 10;
const READY_TIMEOUT_MS = 15000;

// ---------------------------------------------------------------- helpers

/** sessionStorage stand-in, so the "reload" test controls what survives. */
class MemoryStorage implements Storage {
    private _data = new Map<string, string>();
    get length(): number { return this._data.size; }
    clear(): void { this._data.clear(); }
    getItem(key: string): string | null { return this._data.get(key) ?? null; }
    key(index: number): string | null { return [...this._data.keys()][index] ?? null; }
    removeItem(key: string): void { this._data.delete(key); }
    setItem(key: string, value: string): void { this._data.set(key, value); }
}

function testConfig(edit?: (config: NetworkConfig) => void): NetworkConfig {
    const config: NetworkConfig = JSON.parse(JSON.stringify(networkConfig));
    config.session.userId = USER_ID;
    config.debug = params.get('debug') === '1';
    edit?.(config);
    return config;
}

function makeSession(storage: Storage | null = new MemoryStorage(), edit?: (config: NetworkConfig) => void): { session: CoinFlipSession, api: CoinFlipApi } {
    const query = new URLSearchParams(window.location.search);
    query.delete('userId'); // the test config already has it
    const session = createCoinFlipSession(testConfig(edit), { storage, query: query.toString() });
    return { session, api: new CoinFlipApi(session) };
}

/** Anything with once(event, listener): a GameSession or a CoinFlipApi. */
type Emitter = { once(event: string, listener: (...args: never[]) => void): void };

/** Resolves with the args of the next `event`. */
function next<Args extends unknown[]>(target: unknown, event: string, timeoutMs: number = READY_TIMEOUT_MS): Promise<Args> {
    const promise = new Promise<Args>(resolve => {
        (target as Emitter).once(event, ((...args: unknown[]) => resolve(args as Args)) as (...args: never[]) => void);
    });
    return withTimeout(promise, timeoutMs, `No "${event}" event`);
}

function nextReady(session: CoinFlipSession): Promise<[CoinFlipWelcome, ReadyInfo]> {
    return next<[CoinFlipWelcome, ReadyInfo]>(session, 'ready');
}

async function expectError(promise: Promise<unknown>, code: string): Promise<RequestError> {
    try {
        await promise;
    } catch (error) {
        assert(error instanceof RequestError, `Expected a RequestError, got ${String(error)}`);
        assertEqual(error.code, code, 'Error code');
        return error;
    }
    throw new Error(`Expected the request to fail with ${code}, but it succeeded`);
}

/**
 * Quote + place, the way the game will do it: INTERNAL (the server's 1 in 15 failure) and
 * QUOTE_EXPIRED mean no round was created, so a new quote and a new try are safe.
 */
async function placeRound(api: CoinFlipApi, pick: CoinSide = 'heads', bet: number = BET): Promise<Round> {
    for (let attempt = 1; attempt <= 6; attempt++) {
        const quote = await api.getQuote(bet);
        try {
            return await api.placeRound(bet, pick, quote.quoteId);
        } catch (error) {
            const retry = error instanceof RequestError && (error.code === 'INTERNAL' || error.code === 'QUOTE_EXPIRED');
            if (!retry) throw error;
            console.log(`place_round failed with ${error.code} (no round created), retrying`);
        }
    }
    throw new Error('place_round kept failing');
}

/** Acks whatever round is open, so the next test starts clean. */
async function settle(api: CoinFlipApi): Promise<void> {
    const open = await api.getOpenRound();
    if (open) await api.ackRound(open.id);
}

// ---------------------------------------------------------------- tests

const runner = new TestRunner(document.getElementById('results')!);
const { session, api } = makeSession();
let firstWelcome: CoinFlipWelcome;

runner.test(`URL has the game path and userId, no sessionId yet (${session.url})`, () => {
    const url = new URL(session.url);
    assert(url.protocol === 'ws:' || url.protocol === 'wss:', `Protocol must be ws: or wss:, got "${url.protocol}"`);
    assertEqual(url.pathname, `/games/${session.gameId}`, 'Path');
    assertEqual(url.searchParams.get('userId'), USER_ID, 'userId');
    assertEqual(url.searchParams.get('sessionId'), null, 'sessionId before the first welcome');
});

runner.test('requests before the handshake fail with NOT_CONNECTED (nothing is queued)', async () => {
    await expectError(api.getBalance(), 'NOT_CONNECTED');
});

runner.test('start(): hello -> welcome with sessionId, balance and no open round', async () => {
    firstWelcome = await withTimeout(session.start(), READY_TIMEOUT_MS, `No welcome from ${session.url}. Is the server running?`);
    assertEqual(session.state, 'ready', 'State');
    assertEqual(firstWelcome.type, 'welcome', 'Reply type');
    assertEqual(firstWelcome.userId, USER_ID, 'userId');
    assertEqual(firstWelcome.gameId, session.gameId, 'gameId');
    assert(typeof firstWelcome.sessionId === 'string' && firstWelcome.sessionId.length > 0, 'sessionId missing');
    assert(typeof firstWelcome.balance === 'number', 'balance missing');
    assertEqual(firstWelcome.openRound, null, 'openRound for a new user');
    assertEqual(api.balance, firstWelcome.balance, 'api.balance comes from welcome');
});

runner.test('the next connection URL carries the sessionId', () => {
    assertEqual(new URL(session.url).searchParams.get('sessionId'), firstWelcome.sessionId, 'sessionId in URL');
});

runner.test('get_balance: reply matched by reqId', async () => {
    const balance = await api.getBalance();
    assertEqual(balance, firstWelcome.balance, 'Balance');
});

runner.test('ping gets a pong', async () => {
    const rtt = await session.ping();
    assert(rtt >= 0, 'RTT');
    console.log(`ping RTT: ${rtt}ms`);
});

runner.test(`get_quote(${BET}): the server quotes a multiplier`, async () => {
    const quote = await api.getQuote(BET);
    assertEqual(quote.bet, BET, 'Quoted bet');
    assert(quote.quoteId.length > 0, 'quoteId');
    assert(quote.multiplier > 0, `multiplier ${quote.multiplier}`);
    assert(quote.expiresAt > Date.now(), 'expiresAt should be in the future');
    console.log(`quote: ${quote.multiplier}x for ${BET}`);
});

runner.test('get_quote(0) fails with INVALID_BET (server decided, outcome known)', async () => {
    const error = await expectError(api.getQuote(0), 'INVALID_BET');
    assert(error.fromServer && !error.outcomeUnknown, 'Should be a server error with a known outcome');
});

runner.test('place_round with an unknown quoteId fails with QUOTE_EXPIRED', async () => {
    await expectError(api.placeRound(BET, 'heads', 'not-a-quote'), 'QUOTE_EXPIRED');
});

runner.test('full round: place -> round + balance_changed -> ack -> acked', async () => {
    const balances: [number, string][] = [];
    const onBalance = (balance: number, source: string) => balances.push([balance, source]);
    api.on('balance', onBalance);
    try {
        const round = await placeRound(api, 'tails');
        assertEqual(round.state, 'open', 'Round state');
        assertEqual(round.bet, BET, 'Round bet');
        assertEqual(round.pick, 'tails', 'Round pick');
        // Consistency of what the server sent, not a recomputation.
        assertEqual(round.payout === 0, round.result !== round.pick, 'payout is 0 exactly when the pick lost');
        console.log(`round ${round.id}: ${round.result}, ${round.multiplier}x, payout ${round.payout}`);

        await wait(300);
        assert(balances.some(([, source]) => source === 'balance_changed'), 'Expected a balance_changed push after place_round');

        const acked = await api.ackRound(round.id);
        assertEqual(acked.roundId, round.id, 'Acked roundId');
        assertEqual(api.balance, acked.balance, 'api.balance after ack');
        assertEqual(await api.getOpenRound(), null, 'Open round after ack');
    } finally {
        api.off('balance', onBalance);
    }
});

runner.test('ack_round twice: second ack reports alreadyAcked with the server balance', async () => {
    const round = await placeRound(api);
    const first = await api.ackRound(round.id);
    const second = await api.ackRound(round.id);
    assertEqual(first.alreadyAcked, false, 'First ack');
    assertEqual(second.alreadyAcked, true, 'Second ack');
    assertEqual(second.balance, first.balance, 'Balance');
});

runner.test('place_round while a round is open fails with ROUND_OPEN', async () => {
    const round = await placeRound(api);
    try {
        const quote = await api.getQuote(BET);
        await expectError(api.placeRound(BET, 'heads', quote.quoteId), 'ROUND_OPEN');
        const open = await api.getOpenRound();
        assertEqual(open?.id, round.id, 'The open round is still the first one');
    } finally {
        await settle(api);
    }
});

runner.test('drop mid-request: CONNECTION_LOST (outcome unknown), then resumes the same session', async () => {
    const ready = nextReady(session);
    const request = api.getBalance();
    session.simulateDrop();
    const error = await expectError(request, 'CONNECTION_LOST');
    assert(error.outcomeUnknown, 'CONNECTION_LOST must be outcomeUnknown');

    const [welcome, info] = await ready;
    assert(info.isReconnect, 'isReconnect');
    assert(info.resumed, 'resumed');
    assertEqual(welcome.sessionId, firstWelcome.sessionId, 'Same sessionId');
    assertEqual(session.state, 'ready', 'State');
});

runner.test('drop with an open round: welcome brings the same round back, then it can be acked', async () => {
    const round = await placeRound(api, 'heads');
    const ready = nextReady(session);
    session.simulateDrop();
    const [welcome] = await ready;
    assert(welcome.openRound !== null, 'welcome.openRound should hold the round');
    assertEqual(welcome.openRound!.id, round.id, 'Round id');
    assertEqual(welcome.openRound!.result, round.result, 'Result is what the server decided');
    assertEqual(welcome.openRound!.multiplier, round.multiplier, 'Applied multiplier');
    await api.ackRound(round.id);
});

runner.test('page reload: a new GameSession with the saved sessionId resumes the session', async () => {
    // Its own user: the server hands an active user's session to any new connection for that user,
    // so reusing USER_ID here would take over (replace) the main session.
    const storage = new MemoryStorage();
    const reloadUser = (config: NetworkConfig) => { config.session.userId = `${USER_ID}-reload`; };
    const first = makeSession(storage, reloadUser);
    try {
        const welcomeA = await first.session.start();
        first.session.stop();
        await wait(200);

        const second = makeSession(storage, reloadUser);
        try {
            const welcomeB = await withTimeout(second.session.start(), READY_TIMEOUT_MS, 'No welcome after "reload"');
            assertEqual(welcomeB.sessionId, welcomeA.sessionId, 'Same sessionId');
            assertEqual(welcomeB.resumed, true, 'welcome.resumed');
            assertEqual(welcomeB.balance, welcomeA.balance, 'Same balance');
        } finally {
            second.session.stop();
        }
    } finally {
        first.session.stop();
    }
});

runner.test('second connection for the same user: the first gets replaced and does not reconnect', async () => {
    const other = makeSession();
    try {
        const replaced = next<[]>(session, 'replaced');
        const welcomeOther = await withTimeout(other.session.start(), READY_TIMEOUT_MS, 'Second connection got no welcome');
        await replaced;
        assertEqual(session.state, 'replaced', 'First session state');
        assertEqual(welcomeOther.sessionId, firstWelcome.sessionId, 'The new connection took over the same session');
        await expectError(api.getBalance(), 'NOT_CONNECTED');
        await wait(1500);
        assertEqual(session.state, 'replaced', 'Still replaced 1.5 s later (no reconnect fight)');

        // "Play here": take it back.
        const otherReplaced = next<[]>(other.session, 'replaced');
        await withTimeout(session.start(), READY_TIMEOUT_MS, 'Could not take the session back');
        await otherReplaced;
        assertEqual(session.state, 'ready', 'First session ready again');
    } finally {
        other.session.stop();
    }
});

runner.test('unknown game: the server refuses (4004) and the session fails without retrying', async () => {
    const bad = makeSession(null, config => { config.session.gameId = 'not-a-game'; });
    try {
        const failed = next<[string]>(bad.session, 'failed', 5000);
        await expectError(bad.session.start(), 'NOT_CONNECTED');
        const [reason] = await failed;
        assert(reason.includes('UNKNOWN_GAME'), `Reason: ${reason}`);
        assertEqual(bad.session.state, 'failed', 'State');
    } finally {
        bad.session.stop();
    }
});

runner.test('server down: start() fails after the configured retries', async () => {
    if (params.has('wsPort') || params.has('wsHost')) skip('remove the ws* URL overrides to run this one');
    const down = makeSession(null, config => {
        config.server.host = 'localhost';
        config.server.port = 59999;
        config.transport.connectTimeoutMs = 2000;
        config.transport.reconnect = { enabled: true, maxAttempts: 2, initialDelayMs: 100, maxDelayMs: 100, backoffFactor: 1 };
    });
    try {
        await expectError(down.session.start(), 'NOT_CONNECTED');
        assertEqual(down.session.state, 'failed', 'State');
    } finally {
        down.session.stop();
    }
}, 12000);

// ---------------------------------------------------------------- run

runner.run().then(results => {
    session.stop();
    const summary = document.getElementById('summary')!;
    const ok = results.failed === 0;
    summary.className = ok ? 'pass' : 'fail';
    summary.textContent = `${results.passed} passed, ${results.failed} failed, ${results.skipped} skipped` +
        ` (server: ${session.url.split('?')[0]}, user: ${USER_ID})`;
    document.title = `${ok ? '✔' : '✘'} Connection tests`;
});

