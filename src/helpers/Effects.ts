import { Container, Graphics, Application } from "pixi.js";
import gsap from "gsap";
import eventsSystem from "../utils/EventsSystem";

/** Red fade on a loss: how strong it gets and how long it takes in / out. */
const RED_FADE = { color: 0xd4162c, alpha: 0.35, inSeconds: 0.12, outSeconds: 0.6 };

/**
 * Full-screen overlay effects (fades). The SceneManager owns it and keeps it above every scene.
 *  - fade: the scene-transition fade (fadeOut / fadeIn).
 *  - flash: a separate colored layer under it (redFade / colorFade), so a gameplay flash never
 *    fights a scene transition.
 */
export default class Effects extends Container {
    private _fade!: Graphics;
    private _flash!: Graphics;
    private _color: number;

    constructor(app: Application, color: number = 0xffffff) {
        super();
        this._color = color;
        this._createFlash(app);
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

    private _createFlash(app: Application): void {
        // Drawn white and tinted, so any color can reuse it without redrawing.
        const flash = new Graphics().rect(0, 0, app.screen.width, app.screen.height).fill(0xffffff);
        flash.alpha = 0;
        flash.visible = false;
        this.addChild(flash);
        this._flash = flash;
    }

    /**
     * Washes the screen with a color and fades it away: in over inSeconds up to maxAlpha, then out.
     * A new one restarts from the current strength (no stacking).
     */
    public colorFade(color: number, maxAlpha: number = 0.35, inSeconds: number = 0.12, outSeconds: number = 0.6): void {
        const flash = this._flash;
        gsap.killTweensOf(flash);
        flash.tint = color;
        flash.visible = true;
        gsap.timeline({ onComplete: () => { flash.visible = false; } })
            .to(flash, { alpha: maxAlpha, duration: inSeconds, ease: 'power1.out' })
            .to(flash, { alpha: 0, duration: outSeconds, ease: 'power1.in' });
    }

    /** Red wash for a lost flip. */
    public redFade(): void {
        this.colorFade(RED_FADE.color, RED_FADE.alpha, RED_FADE.inSeconds, RED_FADE.outSeconds);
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
        this._flash.clear().rect(0, 0, width, height).fill(0xffffff);
    }
}
