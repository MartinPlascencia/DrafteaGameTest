import { Application } from 'pixi.js';
import gsap from 'gsap';
import SceneManager from './core/SceneManager';
import PreloadScene from './scenes/PreloadScene';
import MainScene from './scenes/MainScene';

import sound from './utils/Sound';
import coinFlipGame from './games/coinflip/CoinFlipGame';

export default class Game {
    private _app!: Application;
    private _sceneManager!: SceneManager;
    private _ready: boolean = false;
    /** Why the game is paused ('hidden', 'manual', 'menu'...). It only resumes when no reason is left. */
    private _pauseReasons: Set<string> = new Set();

    public async initializeGame(width: number, height: number): Promise<void> {
        this._app = new Application();
        await this._app.init({
            autoDensity: true,
            backgroundAlpha: 0,
            width: width,
            height: height,
            // Cap at 2x: 3x phones look the same but cost over twice the fill rate.
            resolution: Math.min(window.devicePixelRatio || 1, 2),
            antialias: true,
        });
        document.body.appendChild(this._app.canvas);

        // Connect right away: the hello / welcome handshake runs while the loading screen loads assets.
        coinFlipGame.start();

        this._sceneManager = new SceneManager(this._app);
        this._sceneManager
            .register('preload', PreloadScene)
            .register('main', MainScene);

        document.addEventListener('visibilitychange', () => {
            document.hidden ? this.pause('hidden') : this.resume('hidden');
        });

        this._ready = true;
        // Catch up with any resize that happened while init was running.
        this.resize(window.innerWidth, window.innerHeight);
        await this._sceneManager.changeScene('preload', { transition: 'none' });
    }

    public resize(width: number, height: number): void {
        if (!this._ready) return;
        this._app.renderer.resize(width, height);
        this._sceneManager.resize(width, height);
    }

    public pause(reason: string = 'manual'): void {
        const wasPaused = this._pauseReasons.size > 0;
        this._pauseReasons.add(reason);
        if (wasPaused || !this._ready) return;

        this._sceneManager.pause();
        gsap.globalTimeline.pause();
        sound.suspend();
    }

    public resume(reason: string = 'manual'): void {
        if (!this._pauseReasons.delete(reason) || this._pauseReasons.size > 0 || !this._ready) return;

        this._sceneManager.resume();
        gsap.globalTimeline.resume();
        sound.resume();
    }

    public get isPaused(): boolean {
        return this._pauseReasons.size > 0;
    }

    /** Master volume, 0..1. */
    public volume(volume: number): void {
        sound.setVolume(volume);
    }

    public get sceneManager(): SceneManager {
        return this._sceneManager;
    }
}
