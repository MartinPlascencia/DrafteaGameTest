import { Application, Container, Ticker } from 'pixi.js';
import gsap from 'gsap';
import BaseScene from './BaseScene';
import Effects from '../helpers/Effects';

export type SceneClass = new (app: Application, sceneManager: SceneManager) => BaseScene;

export interface ChangeSceneOptions {
    /** 'fade' (default) fades through the Effects overlay. 'none' swaps instantly. */
    transition?: 'fade' | 'none';
    /** Duration of each half of the fade, in seconds. */
    duration?: number;
    /** Anything you want to hand to the next scene's init(). */
    data?: unknown;
}

export default class SceneManager {
    private _app: Application;
    private _scenes: Map<string, SceneClass> = new Map();
    private _current: BaseScene | null = null;
    private _currentKey: string | null = null;
    private _currentReady: boolean = false;
    private _changing: boolean = false;
    private _paused: boolean = false;

    /** Scenes live here. */
    private _sceneLayer: Container = new Container();
    /** Always above the scenes (fades, flashes...). */
    private _effects: Effects;

    constructor(app: Application) {
        this._app = app;
        this._sceneLayer.label = 'sceneLayer';
        this._effects = new Effects(app);
        this._effects.label = 'effects';
        this._effects.eventMode = 'none';
        app.stage.addChild(this._sceneLayer, this._effects);
        app.ticker.add(this._update, this);
    }

    public register(key: string, sceneClass: SceneClass): this {
        this._scenes.set(key, sceneClass);
        return this;
    }

    public async changeScene(key: string, options: ChangeSceneOptions = {}): Promise<void> {
        const SceneCtor = this._scenes.get(key);
        if (!SceneCtor) {
            throw new Error(`[SceneManager] Scene "${key}" is not registered.`);
        }
        if (this._changing) {
            console.warn(`[SceneManager] Ignored changeScene("${key}"): a scene change is already in progress.`);
            return;
        }

        const { transition = 'fade', duration = 0.4, data } = options;
        const useFade = transition === 'fade' && this._current !== null;
        this._changing = true;

        try {
            if (useFade) await this._effects.fadeOutAsync(duration);

            this._destroyCurrent();

            const scene = new SceneCtor(this._app, this);
            this._current = scene;
            this._currentKey = key;
            this._sceneLayer.addChild(scene);
            if (this._paused) scene.setPaused(true);

            await scene.init(data);
            scene.resize(this._app.screen.width, this._app.screen.height);
            this._currentReady = true;

            if (useFade) await this._effects.fadeInAsync(duration);
        } finally {
            this._changing = false;
        }
    }

    public resize(width: number, height: number): void {
        this._effects.resize(width, height);
        if (this._current && this._currentReady) this._current.resize(width, height);
    }

    public pause(): void {
        this._paused = true;
        this._current?.setPaused(true);
    }

    public resume(): void {
        this._paused = false;
        this._current?.setPaused(false);
    }

    public get current(): BaseScene | null {
        return this._current;
    }

    public get currentKey(): string | null {
        return this._currentKey;
    }

    public get effects(): Effects {
        return this._effects;
    }

    public get isChanging(): boolean {
        return this._changing;
    }

    private _update(ticker: Ticker): void {
        if (!this._current || !this._currentReady || this._paused) return;
        this._current.update(ticker);
    }

    private _destroyCurrent(): void {
        const scene = this._current;
        if (!scene) return;
        this._current = null;
        this._currentKey = null;
        this._currentReady = false;

        scene.onExit();
        this._killTweensOf(scene);
        this._sceneLayer.removeChild(scene);
        scene.destroy({ children: true });
    }

    /** Stops every GSAP tween still running on the scene's display objects, so none of them touch destroyed objects. */
    private _killTweensOf(root: Container): void {
        const targets: object[] = [];
        const walk = (obj: Container) => {
            targets.push(obj, obj.scale, obj.position, obj.pivot, obj.skew);
            obj.children.forEach(walk);
        };
        walk(root);
        gsap.killTweensOf(targets);
    }
}
