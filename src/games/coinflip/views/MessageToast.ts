import { Container, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import { COLORS, textStyle } from './theme';
import { EFFECTS, LAYOUT } from '../../../data/coinflip/config';

const SIZE = { width: 760, height: 120, padding: 40 };

/**
 * Short message pill ("Not enough balance", "Flip failed, your bet was not taken"...).
 * Pops in, stays a moment, fades out. A new message replaces the current one.
 */
export default class MessageToast extends ScaledContainer {
    private _content: Container = new Container();
    private _background: Graphics = new Graphics();
    private _text: Text;
    private _hideCall: gsap.core.Tween | null = null;

    constructor() {
        super();
        this.eventMode = 'none';
        this.visible = false;
        this._text = new Text({ text: '', style: textStyle(44) });
        this._text.anchor.set(0.5);
        this._content.addChild(this._background, this._text);
        this.addChild(this._content);
        this.scaler.setOriginalSize(SIZE.width, SIZE.height);
        this.scaler.setSizes(LAYOUT.toast);
    }

    /** The message on screen, or null when nothing is showing. */
    public get message(): string | null {
        return this.visible ? this._text.text : null;
    }

    /** Hides the current message right away (e.g. it no longer applies). */
    public hide(): void {
        this._hideCall?.kill();
        this._hideCall = null;
        gsap.killTweensOf(this._content);
        this.visible = false;
    }

    public show(message: string, seconds: number = EFFECTS.toastSeconds): void {
        this._text.text = message;
        this._text.scale.set(1);
        const maxText = SIZE.width - SIZE.padding * 2;
        if (this._text.width > maxText) this._text.scale.set(maxText / this._text.width);
        const width = Math.min(SIZE.width, this._text.width + SIZE.padding * 2);
        this._background.clear()
            .roundRect(-width / 2, -SIZE.height / 2, width, SIZE.height, SIZE.height / 2)
            .fill({ color: COLORS.panel, alpha: 0.95 })
            .stroke({ color: COLORS.panelStroke, width: 3, alignment: 1 });

        this._hideCall?.kill();
        gsap.killTweensOf(this._content);
        this._content.alpha = 1;
        this.visible = true;
        PlaneBasicAnimations.popObject(this._content);
        this._hideCall = gsap.delayedCall(seconds, () => {
            gsap.to(this._content, { alpha: 0, duration: 0.3, onComplete: () => { this.visible = false; } });
        });
    }
}
