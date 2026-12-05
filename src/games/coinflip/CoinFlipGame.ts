import CoinFlipApi, { CoinFlipSession, createCoinFlipSession } from './CoinFlipApi';
import RoundController from './RoundController';
import { BET_LIMITS } from './views/theme';
import startupTimings from '../../utils/StartupTimings';

/**
 * The coin flip's connection and round logic, created once for the whole app (scenes come and go,
 * the connection stays). Game.ts starts it at boot, so the handshake runs while assets load.
 *
 *   import coinFlipGame from '../games/coinflip/CoinFlipGame';
 *   coinFlipGame.controller.flip();
 */
class CoinFlipGame {
    public readonly session: CoinFlipSession;
    public readonly api: CoinFlipApi;
    public readonly controller: RoundController;
    private _started: boolean = false;

    constructor() {
        this.session = createCoinFlipSession();
        this.api = new CoinFlipApi(this.session);
        this.controller = new RoundController(this.session, this.api, BET_LIMITS.default, 'heads');
    }

    /** Connects (hello / welcome). Safe to call more than once. */
    public start(): void {
        if (this._started) return;
        this._started = true;
        this.session.start().then(() => startupTimings.mark('server-welcome')).catch(error => {
            // The controller already reports 'failed' / 'replaced' to the scene.
            console.warn('[CoinFlipGame] Could not start the session:', error);
        });
    }
}

const coinFlipGame = new CoinFlipGame();
export default coinFlipGame;
export { CoinFlipGame };
