import { Assets, BlurFilter, Container, DestroyOptions, Sprite, Spritesheet, Texture } from 'pixi.js';
import gsap from 'gsap';
import { CoinSide } from '../../../types/coinflip';
import { EFFECTS } from '../../../data/coinflip/config';

/** Clip names in assets/spritesheets/coin_animation.json. */
export type CoinClip = 'start_heads' | 'start_tails' | 'loop' | 'end_heads' | 'end_tails';

/**
 * Loop frames (coin_animation.json order): 0 heads face, 1 heads turning, 2 edge, 3 tails turning,
 * 4 tails face, 5 tails turning, 6 edge, 7 heads turning.
 *
 * Entry: start_<side> ends on an edge, so the loop picks up right after the matching edge.
 * Exit: end_<result> starts on an edge, so the loop stops right before the edge whose next face
 * is the result. That way the coin always keeps turning the same way, from any side to any side.
 */
const LOOP_ENTRY: Record<CoinSide, number> = { heads: 3, tails: 7 };
const LOOP_EXIT: Record<CoinSide, number> = { heads: 5, tails: 1 };

/** Frame timing (ms per frame), minimum loops, Turbo speed and blur: effects.json "coin". */
const TIMING = {
    start: EFFECTS.coin.frameMs.start,
    loop: EFFECTS.coin.frameMs.loop,
    /** One value per landing frame: the landing slows down frame by frame to settle. */
    end: EFFECTS.coin.frameMs.end,
    /** Full turns of the loop before landing, even if the result is already known (Turbo skips them). */
    minLoops: EFFECTS.coin.minLoops,
};

/** Playback speed while Turbo is on. */
const TURBO_SPEED = EFFECTS.coin.turboSpeed;

/** Horizontal motion blur while the coin spins on the loop (blend in / out seconds are divided by speed). */
const BLUR = EFFECTS.coin.blur;

type Phase = 'idle' | 'start' | 'loop' | 'end';

/**
 * The coin. It never decides anything: spin() starts an open-ended spin, land(result) lands it on
 * the side it is given (the server's result), from wherever the spin is.
 *
 *   coin.spin();
 *   await coin.land(round.result);
 *
 * Frames are stepped in update(deltaMS) (called by the scene), so a paused game pauses the coin.
 * The clips were drawn at different sizes (the loop coin is ~25% smaller), so every clip gets its
 * own scale that makes its face frame COIN_HEIGHT tall: the coin never jumps in size.
 */
export default class CoinView extends Container {
    /** Height of a face-on coin, in this view's units. */
    public static readonly COIN_HEIGHT = 280;

    /** Playback speed multiplier (Turbo sets it). */
    public speed: number = 1;
    private _turbo: boolean = false;
    /** Loop frames shown in this spin, to count full turns. */
    private _loopFrames: number = 0;

    /** The flip animation; null until it has loaded (background bundle). Until then: static faces. */
    private _sheet: Spritesheet | null = null;
    private _sprite: Sprite;
    private _side: CoinSide = 'heads';
    private _phase: Phase = 'idle';
    private _clip: CoinClip = 'start_heads';
    private _frames: Texture[] = [];
    private _frame: number = 0;
    private _frameTime: number = 0;
    private _spinTime: number = 0;
    private _result: CoinSide | null = null;
    private _landed: (() => void) | null = null;
    /** Only attached while it has strength, so the resting coin costs no filter pass. */
    private _blur: BlurFilter = new BlurFilter({ strengthX: 0, strengthY: 0, quality: BLUR.quality });

    constructor() {
        super();
        if (Assets.cache.has('coin_animation')) this._sheet = Assets.get<Spritesheet>('coin_animation');
        this._sprite = new Sprite();
        this._sprite.anchor.set(0.5);
        this.addChild(this._sprite);
        this.showFace('heads');
    }

    public get side(): CoinSide {
        return this._side;
    }

    public get isSpinning(): boolean {
        return this._phase !== 'idle';
    }

    /** Size for a Scaler: a face-on coin. */
    public get designSize(): { width: number, height: number } {
        return { width: CoinView.COIN_HEIGHT, height: CoinView.COIN_HEIGHT };
    }

    /** The flip animation has loaded: spin() works. Before that the coin can only rest on a face. */
    public get isAnimationReady(): boolean {
        return this._sheet !== null;
    }

    /** Call once the coin_animation bundle has loaded (it loads after START, in the background). */
    public setAnimationReady(): void {
        if (this._sheet || !Assets.cache.has('coin_animation')) return;
        this._sheet = Assets.get<Spritesheet>('coin_animation');
        if (!this.isSpinning) this.showFace(this._side);
    }

    /** Resting on one side. Ignored while spinning. */
    public showFace(side: CoinSide): void {
        if (this.isSpinning) return;
        this._side = side;
        this._phase = 'idle';
        if (!this._sheet) {
            // Not loaded yet: the same resting frame, from sprites/heads.webp / tails.webp (loaded before START).
            const face = Assets.get<Texture>(`coin_face_${side}`);
            this._sprite.texture = face;
            this._sprite.scale.set(CoinView.COIN_HEIGHT / face.orig.height);
            return;
        }
        this._setClip(`start_${side}`, 0);
    }

    /** Starts spinning from the current face, and keeps spinning until land() is called. */
    public spin(): void {
        if (this.isSpinning || !this._sheet) return; // callers wait for isAnimationReady
        this._result = null;
        this._spinTime = 0;
        this._loopFrames = 0;
        this._turbo = false;
        this.speed = 1;
        this._phase = 'start';
        this._setClip(`start_${this._side}`, 0);
    }

    /** Turbo is possible: spinning, the result is known, and it isn't already on. */
    public get canTurbo(): boolean {
        return this.isSpinning && this._result !== null && !this._turbo;
    }

    /**
     * Speeds the rest of the flip up and skips the remaining minimum loops. Only once the result is
     * known (land() was called): it changes the timing, never the side the coin lands on.
     */
    public turbo(): boolean {
        if (!this.canTurbo) return false;
        this._turbo = true;
        this.speed = TURBO_SPEED;
        return true;
    }

    /**
     * Lands on `result` once the spin reaches the right point (after TIMING.minLoops full turns).
     * Resolves when the coin is resting on that side.
     */
    public land(result: CoinSide): Promise<void> {
        if (!this.isSpinning) {
            this.showFace(result);
            return Promise.resolve();
        }
        this._result = result;
        return new Promise(resolve => {
            this._landed = resolve;
        });
    }

    /**
     * Stops a spin with no result (the server answered with an error, so no round exists): the coin
     * goes back to the face it was showing. It never lands on anything it wasn't given.
     */
    public abort(): void {
        if (!this.isSpinning) return;
        this._phase = 'idle';
        this._result = null;
        this._setClip(`start_${this._side}`, 0);
        this._tweenBlur(0, 0);
        const landed = this._landed;
        this._landed = null;
        landed?.();
    }

    public update(deltaMS: number): void {
        if (this._phase === 'idle') return;
        const dt = deltaMS * this.speed;
        this._spinTime += dt;
        this._frameTime += dt;

        while (this.isSpinning && this._frameTime >= this._frameDuration()) {
            this._frameTime -= this._frameDuration();
            this._nextFrame();
        }
    }

    // ---------------------------------------------------------------- sequencing

    private _frameDuration(): number {
        if (this._phase === 'start') return TIMING.start;
        if (this._phase === 'loop') return TIMING.loop;
        return TIMING.end[Math.min(this._frame, TIMING.end.length - 1)];
    }

    private _nextFrame(): void {
        if (this._phase === 'start') {
            if (this._frame < this._frames.length - 1) {
                this._showFrame(this._frame + 1);
            } else {
                this._phase = 'loop';
                this._setClip('loop', LOOP_ENTRY[this._side]);
                this._tweenBlur(BLUR.loopStrengthX, BLUR.inSeconds);
            }
            return;
        }

        if (this._phase === 'loop') {
            const loopsDone = this._loopFrames / this._frames.length;
            const canLand = this._result !== null && (this._turbo || loopsDone >= TIMING.minLoops);
            if (canLand && this._frame === LOOP_EXIT[this._result!]) {
                this._phase = 'end';
                this._setClip(`end_${this._result!}`, 0);
                this._tweenBlur(0, BLUR.outSeconds);
            } else {
                this._showFrame((this._frame + 1) % this._frames.length);
                this._loopFrames++;
            }
            return;
        }

        // end
        if (this._frame < this._frames.length - 1) {
            this._showFrame(this._frame + 1);
        } else {
            this._finishLanding();
        }
    }

    private _finishLanding(): void {
        const result = this._result!;
        this._phase = 'idle';
        this._side = result;
        this._result = null;
        // Small punch on touchdown (on the view itself: its parent owns the screen scale).
        gsap.fromTo(this.scale, { x: 1, y: 1 }, { x: 1.06, y: 1.06, duration: 0.08, yoyo: true, repeat: 1, ease: 'power1.out' });
        const landed = this._landed;
        this._landed = null;
        landed?.();
    }

    /** Tweens the horizontal blur to `strengthX`. 0 seconds = immediately. */
    private _tweenBlur(strengthX: number, seconds: number): void {
        gsap.killTweensOf(this._blur);
        if (strengthX > 0) this._sprite.filters = [this._blur];
        const done = () => {
            if (strengthX === 0) this._sprite.filters = null;
        };
        if (seconds <= 0) {
            this._blur.strengthX = strengthX;
            done();
            return;
        }
        gsap.to(this._blur, {
            strengthX,
            duration: seconds / Math.max(this.speed, 0.01),
            ease: strengthX > 0 ? 'power2.out' : 'power2.in',
            onComplete: done,
        });
    }

    public destroy(options?: DestroyOptions): void {
        gsap.killTweensOf(this._blur);
        this._sprite.filters = null;
        this._blur.destroy();
        super.destroy(options);
    }

    private _setClip(name: CoinClip, frame: number): void {
        this._clip = name;
        this._frames = this._sheet!.animations[name];
        if (!this._frames?.length) throw new Error(`[CoinView] Animation "${name}" not found in coin_animation.`);
        this._sprite.scale.set(CoinView.COIN_HEIGHT / this._faceHeight(name));
        this._frameTime = 0;
        this._showFrame(frame);
    }

    private _showFrame(frame: number): void {
        this._frame = frame;
        this._sprite.texture = this._frames[frame];
    }

    /** Height of the face-on frame of a clip: first frame of start_* and loop, last of end_*. */
    private _faceHeight(name: CoinClip): number {
        const frames = this._sheet!.animations[name];
        const face = name.startsWith('end_') ? frames[frames.length - 1] : frames[0];
        return face.orig.height;
    }
}
