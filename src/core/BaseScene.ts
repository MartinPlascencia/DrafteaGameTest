import { Application, Container, Ticker } from 'pixi.js';
import type SceneManager from './SceneManager';

/**
 * Base class for every scene.
 *
 * Lifecycle (driven by SceneManager):
 *   constructor -> added to stage -> init(data) -> resize(w, h)
 *   -> update(ticker) every frame while not paused
 *   -> onPause() / onResume()
 *   -> onExit() -> destroyed (children included, tweens on them killed)
 *
 * Don't add the scene to the stage, listen to the ticker or the window
 * resize yourself: the SceneManager does it for you.
 */
export default abstract class BaseScene extends Container {
    protected readonly app: Application;
    protected readonly sceneManager: SceneManager;
    private _paused: boolean = false;

    constructor(app: Application, sceneManager: SceneManager) {
        super();
        this.app = app;
        this.sceneManager = sceneManager;
    }

    /** Build the scene. Can be async (e.g. to load a bundle). `data` is what was passed to changeScene. */
    public init(_data?: unknown): void | Promise<void> {}

    /** Called every frame while the scene is ready and not paused. */
    public update(_ticker: Ticker): void {}

    /** Called after init and on every window resize. */
    public resize(_width: number, _height: number): void {}

    /** Called when the game is paused (tab hidden, Game.pause()...). */
    public onPause(): void {}

    /** Called when the game resumes. */
    public onResume(): void {}

    /** Called right before the scene is destroyed. Remove global listeners (eventsSystem, window, etc.) here. */
    public onExit(): void {}

    public get isPaused(): boolean {
        return this._paused;
    }

    /** @internal Used by SceneManager. */
    public setPaused(paused: boolean): void {
        if (paused === this._paused) return;
        this._paused = paused;
        paused ? this.onPause() : this.onResume();
    }
}
