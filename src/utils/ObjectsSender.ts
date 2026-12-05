import ScaledSprite from '../helpers/Scale/ScaledSprite';
import { Sprite, Container, Texture, Assets, DestroyOptions } from 'pixi.js';
import gsap from 'gsap';
import Pool from './Pool';

export default class ObjectsSender extends Container {
    /** Seconds each object takes to fly from its start to its target. */
    public static readonly FLY_SECONDS = 0.5;

    private _pool!: Pool<ScaledSprite>;
    private _pendingCalls: Set<gsap.core.Tween> = new Set();

    constructor() {
        super();
        this._createPool();
    }

    private _createPool(): void {
        this._pool = new Pool();
        this._pool.setFactory(() => {
            const obj = new ScaledSprite(Texture.WHITE);
            obj.scaler.setPortraitScreenSize(0.1, 0.1);
            obj.scaler.setLandscapeScreenSize(0.2, 0.1);
            obj.scaler.ignorePosition = true;
            obj.anchor.set(0.5);
            this.addChild(obj);
            return obj;
        });
    }

    public sendObjects(id: string, fromObject: Sprite | Container, toObject : Sprite | Container, count: number = 3,
        delay: number = 0.1, offsetFrom?: {x: number, y: number}, offsetTo?: {x: number, y: number}): void {
        const duration = ObjectsSender.FLY_SECONDS;
        const fromGlobalPos = this.toLocal(fromObject.getGlobalPosition());
        const toGlobalPos = this.toLocal(toObject.getGlobalPosition());
        for (let i = 0; i < count; i++) {
            const call = gsap.delayedCall(i * delay, () => {
                this._pendingCalls.delete(call);
                const obj = this._pool.get();
                obj.texture = Assets.get(id);
                obj.scaler.setOriginalSize(obj.texture.width, obj.texture.height);
                obj.scaler.resize(window.innerWidth, window.innerHeight);
                obj.position.set(fromGlobalPos.x + (offsetFrom?.x ?? 0), fromGlobalPos.y + (offsetFrom?.y ?? 0));
                gsap.to(obj.position, {
                    x: toGlobalPos.x + (offsetTo?.x ?? 0),
                    y: toGlobalPos.y + (offsetTo?.y ?? 0),
                    duration: duration,
                    ease: 'power1.inOut'
                });
                gsap.to(obj, {
                    alpha: 0,
                    duration: duration * 0.25,
                    delay: duration * 0.75,
                    onComplete: () => this._pool.release(obj),
                });
            });
            this._pendingCalls.add(call);
        }
    }

    public resize(width: number, height: number): void {
        this._pool.all.forEach((obj) => {
            obj.scaler.resize(width, height);
        });
    }

    public destroy(options?: DestroyOptions): void {
        this._pendingCalls.forEach(call => call.kill());
        this._pendingCalls.clear();
        super.destroy(options);
    }
}
