import { Assets, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import ShapeButton from '../../../helpers/ShapeButton';
import { CoinSide } from '../../../types/coinflip';
import { BUTTON_STYLE, COLORS, OPTION_SELECTED_STYLE, OPTION_STYLE, textStyle } from './theme';
import { TEXTS } from '../../../data/coinflip/config';

const SIDES: CoinSide[] = ['heads', 'tails'];

/** Where the list opens, relative to the button. */
export type ListDirection = 'up' | 'down' | 'left';
/** Coin faces: sprites/heads.webp, sprites/tails.webp (game-screen bundle, loaded before START). */
const FACE_FRAME: Record<CoinSide, string> = { heads: 'coin_face_heads', tails: 'coin_face_tails' };
/** Side names: texts.json "sides". */
const LABEL: Record<CoinSide, string> = { heads: TEXTS.sides.heads, tails: TEXTS.sides.tails };

const SIZE = { width: 330, height: 110 };
/** Space between the button and its open list. */
const LIST_GAP = 14;
const OPTION = { width: 306, height: 96, gap: 12, padding: 12 };

/**
 * Heads / tails dropdown: a button showing the current pick (coin face + name + caret) that opens a
 * small list with both sides. The list opens up, down or to the left (setDirection), depending on where the
 * selector sits on screen.
 */
export default class SideSelector extends Container {
    public onChange?: (side: CoinSide) => void;
    /** Called when the list opens or closes (the scene shows a tap-outside-to-close layer). */
    public onToggle?: (open: boolean) => void;

    /** null until the player picks one (the first flip needs a choice). */
    private _side: CoinSide | null = null;
    private _direction: ListDirection = 'up';
    private _button: ShapeButton;
    private _icon: Sprite;
    private _label: Text;
    private _caret: Graphics = new Graphics();
    private _list: Container = new Container();
    private _listHeight: number = 0;
    /** Open state (the list stays visible while its close animation plays). */
    private _open: boolean = false;
    private _options: Map<CoinSide, ShapeButton> = new Map();

    /** `side` null: nothing chosen yet, the button reads "CHOOSE SIDE". */
    constructor(side: CoinSide | null = null) {
        super();

        this._button = new ShapeButton({
            width: SIZE.width, height: SIZE.height, radius: 30, style: BUTTON_STYLE,
            onClick: () => this.toggle(),
        });
        this._icon = this._makeIcon(side ?? 'heads', 76);
        this._icon.x = -SIZE.width / 2 + 54;
        this._label = new Text({ text: '', style: textStyle(40) });
        // Centred in the space between the coin icon and the caret.
        this._label.anchor.set(0.5);
        this._label.x = ((-SIZE.width / 2 + 100) + (SIZE.width / 2 - 52)) / 2;
        this._caret.poly([-12, -6, 12, -6, 0, 8]).fill(COLORS.text);
        this._caret.x = SIZE.width / 2 - 30;
        this._button.content.addChild(this._icon, this._label, this._caret);
        this.addChild(this._button);

        this._createList();
        this.addChild(this._list);
        this._list.visible = false;
        this.side = side;
    }

    public get side(): CoinSide | null {
        return this._side;
    }

    public set side(side: CoinSide | null) {
        this._side = side;
        this._icon.visible = side !== null;
        if (side) {
            this._icon.texture = Assets.get<Texture>(FACE_FRAME[side]);
            this._fitIcon(this._icon, 76);
        }
        this._label.text = side ? LABEL[side] : TEXTS.sides.none;
        // Without the icon the label uses the whole button.
        this._label.x = side ? ((-SIZE.width / 2 + 100) + (SIZE.width / 2 - 52)) / 2 : -26;
        this._label.scale.set(1);
        const maxLabel = side ? SIZE.width - 150 : SIZE.width - 80;
        if (this._label.width > maxLabel) this._label.scale.set(maxLabel / this._label.width);
        this._options.forEach((option, optionSide) => option.setStyle(optionSide === side ? OPTION_SELECTED_STYLE : OPTION_STYLE));
    }

    public get isOpen(): boolean {
        return this._open;
    }

    /** Where the list opens: 'up' when the selector is low on screen, 'down' when it is high. */
    public setDirection(direction: ListDirection): void {
        this._direction = direction;
        this._placeList();
        // The caret (drawn pointing down) points where the list will open.
        this._caret.scale.y = direction === 'up' ? -1 : 1;
        this._caret.rotation = direction === 'left' ? Math.PI / 2 : 0;
    }

    public open(): void {
        if (this._open) return;
        this._open = true;
        gsap.killTweensOf(this._list.scale); // in case it is still closing
        this._list.scale.set(1);
        this._placeList();
        this._list.visible = true;
        this._list.eventMode = 'passive';
        PlaneBasicAnimations.popObject(this._list);
        this.onToggle?.(true);
    }

    public close(): void {
        if (!this._open) return;
        this._open = false;
        this._list.eventMode = 'none'; // no taps on options while it shrinks away
        PlaneBasicAnimations.unpopObject(this._list, () => {
            if (!this._open) this._list.visible = false;
        });
        this.onToggle?.(false);
    }

    public toggle(): void {
        this.isOpen ? this.close() : this.open();
    }

    public set enabled(value: boolean) {
        this._button.enabled = value;
        if (!value) this.close();
    }

    public get enabled(): boolean {
        return this._button.enabled;
    }

    /** Room the open list takes below / above the button (list + its gap to the button). */
    public get listExtent(): number {
        return this._listHeight + LIST_GAP;
    }

    public get designSize(): { width: number, height: number } {
        return { ...SIZE };
    }

    private _createList(): void {
        const height = SIDES.length * OPTION.height + (SIDES.length - 1) * OPTION.gap + OPTION.padding * 2;
        this._listHeight = height;
        const panel = new Graphics()
            .roundRect(-SIZE.width / 2, 0, SIZE.width, height, 26)
            .fill(COLORS.panel)
            .stroke({ color: COLORS.panelStroke, width: 3, alignment: 1 });
        panel.eventMode = 'static'; // taps on the panel's gaps don't fall through
        this._list.addChild(panel);

        SIDES.forEach((side, i) => {
            const option = new ShapeButton({
                width: OPTION.width, height: OPTION.height, radius: 22, style: OPTION_STYLE,
                onClick: () => {
                    this.side = side;
                    this.close();
                    this.onChange?.(side);
                },
            });
            const icon = this._makeIcon(side, 66);
            icon.x = -OPTION.width / 2 + 48;
            const label = new Text({ text: LABEL[side], style: textStyle(38) });
            label.anchor.set(0, 0.5);
            label.x = -OPTION.width / 2 + 92;
            option.content.addChild(icon, label);
            option.y = OPTION.padding + OPTION.height / 2 + i * (OPTION.height + OPTION.gap);
            this._list.addChild(option);
            this._options.set(side, option);
        });
    }

    /**
     * The list's pivot is its edge next to the button, so it pops out of (and back into) the button.
     * Uses the fixed list height: the measured one is 0 while the list is scaled to 0.
     */
    private _placeList(): void {
        const gap = LIST_GAP;
        if (this._direction === 'left') {
            // Pivot on the list's right edge, centred: it pops out sideways from the button.
            this._list.pivot.set(SIZE.width / 2, this._listHeight / 2);
            this._list.position.set(-SIZE.width / 2 - gap, 0);
        } else if (this._direction === 'up') {
            this._list.pivot.set(0, this._listHeight);
            this._list.position.set(0, -SIZE.height / 2 - gap);
        } else {
            this._list.pivot.set(0, 0);
            this._list.position.set(0, SIZE.height / 2 + gap);
        }
    }

    private _makeIcon(side: CoinSide, height: number): Sprite {
        const icon = new Sprite(Assets.get<Texture>(FACE_FRAME[side]));
        icon.anchor.set(0.5);
        this._fitIcon(icon, height);
        return icon;
    }

    private _fitIcon(icon: Sprite, height: number): void {
        icon.scale.set(height / icon.texture.orig.height);
    }
}
