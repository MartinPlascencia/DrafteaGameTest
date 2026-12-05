import { Container, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import ShapeButton from '../../../helpers/ShapeButton';
import SplashParticles from '../../../utils/SplashParticles';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import { ParticlesData } from '../../../types/game';
import { COLORS, FLIP_STYLE, formatMoney, textStyle } from './theme';
import { TEXTS, EFFECTS, LAYOUT, GAME } from '../../../data/coinflip/config';

const PANEL = { width: 720, height: 720 };
/** Timings and the coin bursts: effects.json "winScreen". */
const WIN = EFFECTS.winScreen;
const COIN_BURSTS = WIN.coinBursts;

export type WinInfo = {
    /** What the server paid. */
    payout: number,
    /** The multiplier the server applied. */
    multiplier: number,
};

/**
 * Win celebration: dimmed screen, bursts of spinning coins, "YOU WIN!", the payout counting up,
 * the applied multiplier and a CLAIM button. Shows only numbers it is given (the server's round);
 * it computes nothing. Call update(deltaTime) every frame.
 */
export default class WinScreen extends Container {
    /** CLAIM pressed. The screen is already closing. */
    public onClaim?: () => void;

    private _backdrop: Graphics = new Graphics();
    private _coins: SplashParticles = new SplashParticles();
    private _panel: ScaledContainer = new ScaledContainer();
    private _content: Container = new Container();
    private _amount: Text;
    private _multiplier: Text;
    private _claim: ShapeButton;
    private _counter = { value: 0 };
    private _screen = { width: 0, height: 0 };

    constructor() {
        super();
        this.visible = false;

        this._backdrop.eventMode = 'static'; // blocks taps on the game underneath
        this.addChild(this._backdrop);
        // The coins are not a child: the scene puts `coinLayer` in front of everything (see coinLayer).

        this._panel.scaler.setSizes(LAYOUT.winScreen);
        this._panel.scaler.setOriginalSize(PANEL.width, PANEL.height);
        this._panel.addChild(this._content);
        this.addChild(this._panel);

        const title = new Text({ text: TEXTS.winScreen.title, style: textStyle(120) });
        title.anchor.set(0.5);
        title.y = -230;

        this._amount = new Text({ text: '0.00', style: textStyle(140, COLORS.multiplier) });
        this._amount.anchor.set(0.5);
        this._amount.y = -60;

        const caption = new Text({ text: TEXTS.winScreen.multiplierCaption, style: textStyle(34, COLORS.textMuted) });
        caption.anchor.set(0.5);
        caption.y = 70;
        this._multiplier = new Text({ text: '', style: textStyle(64) });
        this._multiplier.anchor.set(0.5);
        this._multiplier.y = 125;

        this._claim = new ShapeButton({
            width: 380, height: 124, style: FLIP_STYLE,
            text: TEXTS.winScreen.claim, textStyle: textStyle(64),
            onClick: () => this.claim(),
        });
        this._claim.y = 280;

        this._content.addChild(title, this._amount, caption, this._multiplier, this._claim);
    }

    /**
     * The flying coins. Not part of this container, so the scene can put them in front of everything
     * (confetti included). Add it to the scene once; it is screen-space like this screen.
     */
    public get coinLayer(): SplashParticles {
        return this._coins;
    }

    /** Fully closed (the fade after CLAIM finished). */
    public onClosed?: () => void;

    /** Waiting for CLAIM. False as soon as CLAIM is pressed, even while the screen fades out. */
    public get isShowing(): boolean {
        return this.visible && !this._closing;
    }

    private _closing: boolean = false;

    public show(win: WinInfo): void {
        gsap.killTweensOf(this);
        this._closing = false;
        this.visible = true;
        this.alpha = 1;
        this._claim.enabled = true;
        this._multiplier.text = `x${win.multiplier.toFixed(2)}`;

        // Payout counts up from 0 (the final value is exactly the server's payout).
        gsap.killTweensOf(this._counter);
        this._counter.value = 0;
        this._setAmount(0);
        gsap.to(this._counter, {
            value: win.payout,
            duration: WIN.countUpSeconds,
            ease: 'power2.out',
            onUpdate: () => this._setAmount(this._counter.value),
            onComplete: () => {
                this._setAmount(win.payout);
                PlaneBasicAnimations.wiggleObject(this._amount, WIN.amountWiggle.seconds, WIN.amountWiggle.scale);
            },
        });

        PlaneBasicAnimations.popObject(this._content);
        const center = { x: this._screen.width / 2, y: this._screen.height * COIN_BURSTS.y };
        this._coins.showMultipleSplashParticles(this._coinSplash(), center, COIN_BURSTS.times, COIN_BURSTS.secondsBetween);
    }

    /** Closes the screen and reports the claim. */
    public claim(): void {
        if (!this.visible || this._closing || !this._claim.enabled) return;
        this._closing = true;
        this._claim.enabled = false;
        this._coins.cancelPendingBursts();
        gsap.killTweensOf(this._counter);
        gsap.to(this, {
            alpha: 0,
            duration: WIN.closeSeconds,
            onComplete: () => {
                this.visible = false;
                this.alpha = 1;
                this._closing = false;
                this.onClosed?.();
            },
        });
        this.onClaim?.();
    }

    public update(deltaTime: number): void {
        // Always: coins already flying finish their fall after CLAIM closes the screen.
        this._coins.updateParticles(deltaTime);
    }

    public resize(width: number, height: number): void {
        this._screen.width = width;
        this._screen.height = height;
        this._backdrop.clear().rect(0, 0, width, height).fill({ color: COLORS.backdrop, alpha: WIN.backdropAlpha });
        this._panel.scaler.resize(width, height);
    }

    private _setAmount(value: number): void {
        this._amount.text = formatMoney(value);
    }

    /** Spinning coins (coin.json, frames coin_00..coin_19), sized for this screen. */
    private _coinSplash(): ParticlesData {
        const unit = Math.min(this._screen.width, this._screen.height);
        const scale = unit / 100; // coin frames are 100px; sizes in the JSON are fractions of `unit`
        return {
            id: 'coin_00',
            frameId: 'coin_',
            type: 'animation',
            numberOfFrames: 20,
            frameRate: COIN_BURSTS.frameRate,
            frameRateVariation: COIN_BURSTS.frameRateVariation,
            randomDirection: COIN_BURSTS.randomDirection,
            randomAngle: COIN_BURSTS.randomAngle,
            speed: unit * COIN_BURSTS.speed,
            numberOfParticles: COIN_BURSTS.numberOfParticles,
            scale: {
                portrait: { from: scale * COIN_BURSTS.size.from, to: scale * COIN_BURSTS.size.to },
                landscape: { from: scale * COIN_BURSTS.size.from, to: scale * COIN_BURSTS.size.to },
            },
            disappearSeconds: COIN_BURSTS.disappearSeconds,
        };
    }
}
