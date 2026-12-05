import { Container, Sprite, Texture, TextStyleOptions } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from './Scale/ScaledContainer';
import ScaledBitmapText from './Scale/ScaledBitmapText';
import ScaledText from './Scale/ScaledText';
import sound from '../utils/Sound';
import { FONTS } from '../data/fonts';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';

export interface ButtonOptions {
    /** Background texture: an asset alias (e.g. 'play_btn') or a Texture. */
    texture: string | Texture;
    /** Texture shown while disabled. If not set, the button is faded with disabledAlpha. */
    disabledTexture?: string | Texture;
    /** Scale of the background texture (and of everything inside the button). Default 1. */
    textureScale?: number;

    /** Label. Leave it out for an icon-only button. */
    text?: string;
    /** Font family. For bitmap fonts, the `face` name from the .fnt file. Default: the game font (FONTS.main). */
    fontFamily?: string;
    /** Font size. Default 45. */
    fontSize?: number;
    /** true: BitmapText (fontFamily is a loaded bitmap font). false: regular Text. Default false. */
    bitmapFont?: boolean;
    /** Text color. Tints bitmap fonts, fills regular text. Default: font's own colors / white. */
    textColor?: number | string;
    /** Extra style for regular (non-bitmap) Text: stroke, dropShadow, fontWeight... */
    textStyle?: Partial<TextStyleOptions>;
    /** Text offset as a fraction of the background size. { x: 0, y: -0.06 } = 6% of its height up. */
    textOffset?: { x: number; y: number };
    /** The text shrinks to fit this fraction of the background width. Default 0.8. */
    textMaxWidth?: number;

    /** Sound key played on click (from assets.json). null for silence. Default 'click'. */
    sound?: string | null;
    /** Alpha while disabled when there is no disabledTexture. Default 0.5. */
    disabledAlpha?: number;
    /** Starts enabled? Default true. */
    enabled?: boolean;

    /** Called when the button is pressed, once the press animation (PlaneBasicAnimations.animateButton) ends. */
    onClick?: (button: Button) => void;
}

/**
 * Button with a background texture and an optional label.
 *
 *   const play = new Button({ texture: 'play_btn', text: 'Play', onClick: () => start() });
 *   play.position.set(x, y);
 *   container.addChild(play);
 *
 * The press animation (PlaneBasicAnimations.animateButton) runs on an inner container, so you can freely scale, move,
 * pop or fade the button itself. It extends ScaledContainer, so it also has a scaler
 * (original size already set to its own size).
 */
export default class Button extends ScaledContainer {
    /** Called when the button is clicked/tapped. Can be replaced at any time. */
    public onClick?: (button: Button) => void;

    private _content: Container = new Container();
    private _background: Sprite;
    private _label?: ScaledBitmapText | ScaledText;
    private _texture: Texture;
    private _disabledTexture?: Texture;
    private _enabled: boolean = true;
    /** True while the press animation is playing (ignores more presses). */
    private _busy: boolean = false;

    private _sound: string | null;
    private _disabledAlpha: number;
    private _textMaxWidth: number;
    private _textOffset: { x: number; y: number };

    constructor(options: ButtonOptions) {
        super();
        this._texture = Button._toTexture(options.texture);
        this._disabledTexture = options.disabledTexture ? Button._toTexture(options.disabledTexture) : undefined;
        this._sound = options.sound === undefined ? 'click' : options.sound;
        this._disabledAlpha = options.disabledAlpha ?? 0.5;
        this._textMaxWidth = options.textMaxWidth ?? 0.8;
        this._textOffset = options.textOffset ?? { x: 0, y: 0 };
        this.onClick = options.onClick;

        this.addChild(this._content);

        this._background = new Sprite(this._texture);
        this._background.anchor.set(0.5);
        this._background.scale.set(options.textureScale ?? 1);
        this._content.addChild(this._background);

        if (options.text !== undefined) {
            this._createLabel(options);
        }

        this.scaler.setOriginalSize(this.width, this.height);
        this._addEvents();
        this.enabled = options.enabled ?? true;
    }

    private _createLabel(options: ButtonOptions): void {
        const useBitmap = options.bitmapFont ?? false;
        const style: Partial<TextStyleOptions> = {
            fontFamily: options.fontFamily ?? FONTS.main,
            fontSize: options.fontSize ?? 45,
            align: 'center',
        };

        let label: ScaledBitmapText | ScaledText;
        if (useBitmap) {
            label = new ScaledBitmapText({ text: options.text, style });
            if (options.textColor !== undefined) label.tint = options.textColor;
        } else {
            label = new ScaledText({
                text: options.text,
                style: { fill: options.textColor ?? 0xffffff, ...style, ...options.textStyle },
            });
        }
        label.anchor.set(0.5);
        this._content.addChild(label);
        this._label = label;
        this._layoutLabel();
    }

    private _layoutLabel(): void {
        if (!this._label) return;
        const bg = this._background;
        this._label.position.set(this._textOffset.x * bg.width, this._textOffset.y * bg.height);
        this._label.wrapText(bg.width * this._textMaxWidth);
    }

    private _addEvents(): void {
        this.on('pointerdown', this._onDown, this);
    }

    private _onDown(): void {
        if (!this._enabled || this._busy) return;
        this._busy = true;
        if (this._sound) sound.playSound(this._sound);
        // Animated on the inner container so it doesn't fight with popObject/scaling on the button.
        // reactivate = true: animateButton turns the content's events off while it plays.
        PlaneBasicAnimations.animateButton(this._content, () => {
            this._busy = false;
            if (this._enabled) this.onClick?.(this);
        }, true);
    }

    public get enabled(): boolean {
        return this._enabled;
    }

    public set enabled(value: boolean) {
        this._enabled = value;
        this.eventMode = value ? 'static' : 'none';
        this.cursor = value ? 'pointer' : 'default';
        if (this._disabledTexture) {
            this._background.texture = value ? this._texture : this._disabledTexture;
            this._content.alpha = 1;
        } else {
            this._content.alpha = value ? 1 : this._disabledAlpha;
        }
        if (!value && this._busy) {
            // Disabled mid-animation: stop it and reset.
            this._busy = false;
            gsap.killTweensOf(this._content.scale);
            this._content.scale.set(1);
            this._content.eventMode = 'passive';
        }
    }

    public get text(): string {
        return this._label?.text ?? '';
    }

    /** Changes the label (and shrinks it again to fit). Only for buttons created with `text`. */
    public set text(value: string) {
        if (!this._label) {
            console.warn('Button: this button was created without text.');
            return;
        }
        this._label.text = value;
        this._layoutLabel();
    }

    /** Changes the background texture (keeps the label layout in sync). */
    public setTexture(texture: string | Texture, disabledTexture?: string | Texture): void {
        this._texture = Button._toTexture(texture);
        if (disabledTexture) this._disabledTexture = Button._toTexture(disabledTexture);
        this._background.texture = !this._enabled && this._disabledTexture ? this._disabledTexture : this._texture;
        this._layoutLabel();
    }

    public get background(): Sprite {
        return this._background;
    }

    /** The text display object (undefined for icon-only buttons). */
    public get textObject(): ScaledBitmapText | ScaledText | undefined {
        return this._label;
    }

    private static _toTexture(texture: string | Texture): Texture {
        return typeof texture === 'string' ? Texture.from(texture) : texture;
    }
}
