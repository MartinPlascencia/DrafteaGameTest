import { Container, Graphics, Application } from "pixi.js";
import gsap from "gsap";
import eventsSystem from "../utils/EventsSystem";

/**
 * Full-screen overlay effects (fades). The SceneManager owns it and keeps it above every scene.
 */
export default class Effects extends Container {
    private _fade!: Graphics;
    private _color: number;

    constructor(app: Application, color: number = 0xffffff) {
        super();
        this._color = color;
        this._createFade(app);
        this._addEvents();
    }

    private _addEvents(): void {
        eventsSystem.on('fadeIn', this.fadeIn.bind(this));
        eventsSystem.on('fadeOut', this.fadeOut.bind(this));
        eventsSystem.on('fadeInOut', this.fadeInOut.bind(this));
    }

    private _createFade(app: Application): void {
        const fade = new Graphics().rect(0, 0, app.screen.width, app.screen.height).fill(this._color);
        this.addChild(fade);
        fade.alpha = 0;
        this._fade = fade;
    }

    /** Fades the screen TO the overlay color (screen gets covered). */
    public fadeOut(duration: number = 0.4, callback: (() => void) | undefined = undefined): void {
        gsap.killTweensOf(this._fade);
        gsap.to(this._fade, {
            alpha: 1,
            duration: duration,
            ease: 'linear',
            onComplete: () => callback?.(),
        });
    }

    /** Fades the overlay away (screen gets revealed). */
    public fadeIn(duration: number = 0.4, callback: (() => void) | undefined = undefined): void {
        gsap.killTweensOf(this._fade);
        this._fade.alpha = 1;
        gsap.to(this._fade, {
            alpha: 0,
            duration: duration,
            ease: 'linear',
            onComplete: () => callback?.(),
        });
    }

    public fadeOutAsync(duration: number = 0.4): Promise<void> {
        return new Promise(resolve => this.fadeOut(duration, resolve));
    }

    public fadeInAsync(duration: number = 0.4): Promise<void> {
        return new Promise(resolve => this.fadeIn(duration, resolve));
    }

    public fadeInOut(duration: number = 0.4, delay: number = 0, callback: (() => void) | undefined = undefined): void {
        gsap.delayedCall(delay, () => {
            this.fadeOut(duration, () => {
                this.fadeIn(duration);
                callback?.();
            });
        });
    }

    public resize(width: number, height: number): void {
        this._fade.clear().rect(0, 0, width, height).fill(this._color);
    }
}
