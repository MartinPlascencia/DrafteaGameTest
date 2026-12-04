import { Container, Graphics, Text, TextStyleOptions } from 'pixi.js';
import gsap from 'gsap';
import sound from '../utils/Sound';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';

export interface ShapeStyle {
    fill: number;
    fillAlpha?: number;
    stroke?: { color: number; width: number; alpha?: number };
}

export interface ShapeButtonOptions {
    /** Default 'roundedRect'. */
    shape?: 'roundedRect' | 'circle';
    /** Width, or diameter for a circle. */
    width: number;
    /** Height (rounded rect only). Default: width. */
    height?: number;
    /** Corner radius (rounded rect only). Default: height / 2 (pill). */
    radius?: number;
    style: ShapeStyle;
    /** Label. Leave it out and add your own children to `content` (icons, two-line labels...). */
    text?: string;
    textStyle?: Partial<TextStyleOptions>;
    /** The label shrinks to fit this fraction of the width. Default 0.8. */
    textMaxWidth?: number;
    /** Sound key played on press. null for silence. Default 'click'. */
    sound?: string | null;
    /** Alpha while disabled. Default 0.45. */
    disabledAlpha?: number;
    enabled?: boolean;
    /**
     * true: onClick fires as soon as the button is pressed, while the press animation plays.
     * Default false: after the animation (the template's Button behaviour). Use it where a delay
     * would be felt (FLIP / TURBO).
     */
    instant?: boolean;
    onClick?: (button: ShapeButton) => void;
}

/**
 * Button drawn with Graphics (rounded rect or circle) instead of a texture: no art needed and it
 * stays sharp at any scale. Same feel as Button (press animation, sound, enabled state).
 *
 *   const flip = new ShapeButton({ shape: 'circle', width: 200, style: { fill: 0xa12cff }, text: 'FLIP' });
 *
 * The background and label live in `content`, which is what the press animation scales, so the
 * button itself can be moved, popped or scaled freely. Add custom children to `content`.
 */
export default class ShapeButton extends Container {
    public onClick?: (button: ShapeButton) => void;

    private _content: Container = new Container();
    private _background: Graphics = new Graphics();
    private _label?: Text;
    private _shape: 'roundedRect' | 'circle';
    private _width: number;
    private _height: number;
    private _radius: number;
    private _style: ShapeStyle;
    private _textMaxWidth: number;
    private _sound: string | null;
    private _disabledAlpha: number;
    private _enabled: boolean = true;
    private _busy: boolean = false;
    private _instant: boolean;

    constructor(options: ShapeButtonOptions) {
        super();
        this._shape = options.shape ?? 'roundedRect';
        this._width = options.width;
        this._height = this._shape === 'circle' ? options.width : options.height ?? options.width;
        this._radius = options.radius ?? this._height / 2;
        this._style = options.style;
        this._textMaxWidth = options.textMaxWidth ?? 0.8;
        this._sound = options.sound === undefined ? 'click' : options.sound;
        this._disabledAlpha = options.disabledAlpha ?? 0.45;
        this._instant = options.instant ?? false;
        this.onClick = options.onClick;

        this.addChild(this._content);
        this._content.addChild(this._background);
        this._draw();

        if (options.text !== undefined) {
            const label = new Text({ text: options.text, style: { fill: 0xffffff, align: 'center', ...options.textStyle } });
            label.anchor.set(0.5);
            this._content.addChild(label);
            this._label = label;
            this._fitLabel();
        }

        this.on('pointerdown', this._onDown, this);
        this.enabled = options.enabled ?? true;
    }

    /** Changes the colors (e.g. selected / not selected). */
    public setStyle(style: ShapeStyle): void {
        this._style = style;
        this._draw();
    }

    public get content(): Container {
        return this._content;
    }

    public get background(): Graphics {
        return this._background;
    }

    public get textObject(): Text | undefined {
        return this._label;
    }

    public get buttonWidth(): number {
        return this._width;
    }

    public get buttonHeight(): number {
        return this._height;
    }

    public get text(): string {
        return this._label?.text ?? '';
    }

    public set text(value: string) {
        if (!this._label) return;
        this._label.text = value;
        this._fitLabel();
    }

    public get enabled(): boolean {
        return this._enabled;
    }

    public set enabled(value: boolean) {
        this._enabled = value;
        this.eventMode = value ? 'static' : 'none';
        this.cursor = value ? 'pointer' : 'default';
        this._content.alpha = value ? 1 : this._disabledAlpha;
        if (!value && this._busy) {
            this._busy = false;
            gsap.killTweensOf(this._content.scale);
            this._content.scale.set(1);
            this._content.eventMode = 'passive';
        }
    }

    private _onDown(): void {
        if (!this._enabled || this._busy) return;
        this._busy = true;
        if (this._sound) sound.playSound(this._sound);
        if (this._instant) this.onClick?.(this);
        PlaneBasicAnimations.animateButton(this._content, () => {
            this._busy = false;
            if (!this._instant && this._enabled) this.onClick?.(this);
        }, true);
    }

    private _draw(): void {
        const { fill, fillAlpha = 1, stroke } = this._style;
        const g = this._background.clear();
        if (this._shape === 'circle') {
            g.circle(0, 0, this._width / 2);
        } else {
            g.roundRect(-this._width / 2, -this._height / 2, this._width, this._height, this._radius);
        }
        g.fill({ color: fill, alpha: fillAlpha });
        if (stroke) g.stroke({ color: stroke.color, width: stroke.width, alpha: stroke.alpha ?? 1, alignment: 1 });
    }

    private _fitLabel(): void {
        if (!this._label) return;
        this._label.scale.set(1);
        const max = this._width * this._textMaxWidth;
        if (this._label.width > max) this._label.scale.set(max / this._label.width);
    }
}
