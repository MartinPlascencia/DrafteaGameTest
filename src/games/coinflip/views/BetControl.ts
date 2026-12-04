import { Container, Text } from 'pixi.js';
import gsap from 'gsap';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import ShapeButton from '../../../helpers/ShapeButton';
import { BUTTON_STYLE, COLORS, textStyle } from './theme';

/** Same size as the side selector, so the two buttons either side of FLIP match. */
const SIZE = { width: 330, height: 110 };
/** Multiplier block above the button: "MULTIPLIER" caption, then the value. */
const MULTIPLIER = { valueY: -SIZE.height / 2 - 42, captionY: -SIZE.height / 2 - 92, top: SIZE.height / 2 + 112 };

/**
 * Bet button ("BET" + amount) with the quoted multiplier above it ("MULTIPLIER" + value).
 * The multiplier is only ever what the server quoted: setMultiplier(null) shows "x—" while unknown.
 */
export default class BetControl extends Container {
    /** Tapped the bet button: the scene opens the bet picker. */
    public onOpen?: () => void;

    private _button: ShapeButton;
    private _value: Text;
    private _multiplier: Text;

    constructor(bet: number) {
        super();
        this._button = new ShapeButton({
            width: SIZE.width, height: SIZE.height, radius: 30, style: BUTTON_STYLE,
            onClick: () => this.onOpen?.(),
        });
        const caption = new Text({ text: 'BET', style: textStyle(26, COLORS.textMuted) });
        caption.anchor.set(0.5);
        caption.y = -26;
        this._value = new Text({ text: '', style: textStyle(56) });
        this._value.anchor.set(0.5);
        this._value.y = 14;
        this._button.content.addChild(caption, this._value);
        this.addChild(this._button);

        const multiplierCaption = new Text({ text: 'MULTIPLIER', style: textStyle(26, COLORS.textMuted) });
        multiplierCaption.anchor.set(0.5);
        multiplierCaption.y = MULTIPLIER.captionY;
        this._multiplier = new Text({ text: 'x—', style: textStyle(52, COLORS.multiplier) });
        this._multiplier.anchor.set(0.5);
        this._multiplier.y = MULTIPLIER.valueY;
        this.addChild(multiplierCaption, this._multiplier);

        this.setBet(bet);
    }

    public setBet(bet: number): void {
        this._value.text = String(bet);
        const max = SIZE.width * 0.8;
        this._value.scale.set(1);
        if (this._value.width > max) this._value.scale.set(max / this._value.width);
    }

    /** The multiplier the server quoted for the current bet, or null while there is none. */
    public setMultiplier(multiplier: number | null): void {
        this._multiplier.text = multiplier === null ? 'x—' : `x${multiplier.toFixed(2)}`;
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

    /** Extent around the button's centre, multiplier block included. */
    public get extents(): { halfWidth: number, top: number, bottom: number } {
        return { halfWidth: SIZE.width / 2, top: MULTIPLIER.top, bottom: SIZE.height / 2 };
    }
}
