import { Container, Text } from 'pixi.js';
import gsap from 'gsap';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import ShapeButton from '../../../helpers/ShapeButton';
import { BUTTON_STYLE, COLORS, formatMoney, textStyle } from './theme';
import { TEXTS } from '../../../data/coinflip/config';

/** Same size as the side selector, so the two buttons either side of FLIP match. */
const SIZE = { width: 330, height: 110 };
/** Multiplier block above the button: "MULTIPLIER" caption, then the value. */
const MULTIPLIER = { valueY: -SIZE.height / 2 - 42, captionY: -SIZE.height / 2 - 92, top: SIZE.height / 2 + 112 };
/** Estimated win block under the button: "EST. WIN" caption, then the amount. */
const ESTIMATE = { captionY: SIZE.height / 2 + 26, valueY: SIZE.height / 2 + 64, bottom: SIZE.height / 2 + 92 };

/**
 * Bet button ("BET" + amount) with the quoted multiplier above it ("MULTIPLIER" + value) and the
 * estimated win under it ("EST. WIN" + amount).
 * The multiplier is only ever what the server quoted: setMultiplier(null) shows "x—" while unknown.
 * The estimate is display arithmetic (bet × quoted multiplier), labelled as an estimate: the real
 * payout is always the one in the server's round.
 */
export default class BetControl extends Container {
    /** Tapped the bet button: the scene opens the bet picker. */
    public onOpen?: () => void;

    private _button: ShapeButton;
    private _value: Text;
    private _multiplier: Text;
    private _estimate: Text;
    private _bet: number = 0;
    private _quotedMultiplier: number | null = null;

    constructor(bet: number) {
        super();
        this._button = new ShapeButton({
            width: SIZE.width, height: SIZE.height, radius: 30, style: BUTTON_STYLE,
            onClick: () => this.onOpen?.(),
        });
        const caption = new Text({ text: TEXTS.bet.caption, style: textStyle(26, COLORS.textMuted) });
        caption.anchor.set(0.5);
        caption.y = -26;
        this._value = new Text({ text: '', style: textStyle(56) });
        this._value.anchor.set(0.5);
        this._value.y = 14;
        this._button.content.addChild(caption, this._value);
        this.addChild(this._button);

        const multiplierCaption = new Text({ text: TEXTS.bet.multiplierCaption, style: textStyle(26, COLORS.textMuted) });
        multiplierCaption.anchor.set(0.5);
        multiplierCaption.y = MULTIPLIER.captionY;
        this._multiplier = new Text({ text: 'x—', style: textStyle(52, COLORS.multiplier) });
        this._multiplier.anchor.set(0.5);
        this._multiplier.y = MULTIPLIER.valueY;
        this.addChild(multiplierCaption, this._multiplier);

        const estimateCaption = new Text({ text: TEXTS.bet.estimateCaption, style: textStyle(26, COLORS.textMuted) });
        estimateCaption.anchor.set(0.5);
        estimateCaption.y = ESTIMATE.captionY;
        this._estimate = new Text({ text: '—', style: textStyle(44) });
        this._estimate.anchor.set(0.5);
        this._estimate.y = ESTIMATE.valueY;
        this.addChild(estimateCaption, this._estimate);

        this.setBet(bet);
    }

    public setBet(bet: number): void {
        this._bet = bet;
        this._value.text = String(bet);
        const max = SIZE.width * 0.8;
        this._value.scale.set(1);
        if (this._value.width > max) this._value.scale.set(max / this._value.width);
        this._updateEstimate();
    }

    /** The multiplier the server quoted for the current bet, or null while there is none. */
    public setMultiplier(multiplier: number | null): void {
        this._quotedMultiplier = multiplier;
        this._multiplier.text = multiplier === null ? 'x—' : `x${multiplier.toFixed(2)}`;
        this._updateEstimate();
    }

    /** bet × quoted multiplier, in whole cents. "—" while there is no quote (never a guessed number). */
    private _updateEstimate(): void {
        if (this._quotedMultiplier === null) {
            this._estimate.text = '—';
            return;
        }
        this._estimate.text = formatMoney(Math.round(this._bet * this._quotedMultiplier * 100) / 100);
        const max = SIZE.width * 0.9;
        this._estimate.scale.set(1);
        if (this._estimate.width > max) this._estimate.scale.set(max / this._estimate.width);
    }

    /** The multiplier value text (e.g. to aim effects at it). */
    public get multiplierText(): Text {
        return this._multiplier;
    }

    /** Wiggles the multiplier value. Restarts cleanly if called again while it is still wiggling. */
    public wiggleMultiplier(): void {
        gsap.killTweensOf(this._multiplier.scale);
        this._multiplier.scale.set(1);
        PlaneBasicAnimations.wiggleObject(this._multiplier, 0.15, 1.3);
    }

    public set enabled(value: boolean) {
        this._button.enabled = value;
    }

    public get enabled(): boolean {
        return this._button.enabled;
    }

    /** Extent around the button's centre, multiplier (above) and estimate (below) included. */
    public get extents(): { halfWidth: number, top: number, bottom: number } {
        return { halfWidth: SIZE.width / 2, top: MULTIPLIER.top, bottom: ESTIMATE.bottom };
    }
}
