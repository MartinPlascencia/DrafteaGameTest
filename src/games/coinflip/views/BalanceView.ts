import { Assets, Container, Sprite, Spritesheet, Text } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import { COLORS, formatMoney, textStyle } from './theme';

const ICON_HEIGHT = 80;
const DESIGN = { width: 420, height: 100 };

/**
 * Balance, bottom left. Its origin is its bottom-left corner, so the scaler's screen position is
 * where that corner goes. Only shows numbers the server sent (setBalance(null) = not known yet).
 *
 * The icon is a coin face for now: swap the texture when the real icon is in an atlas (setIcon).
 */
export default class BalanceView extends ScaledContainer {
    private _icon: Sprite;
    private _value: Text;
    /** What the text shows right now (it rolls toward the latest server balance). */
    private _shown = { value: 0 };
    private _known: boolean = false;

    constructor() {
        super();
        const content = new Container();
        this.addChild(content);

        const sheet = Assets.get<Spritesheet>('coin_animation');
        this._icon = new Sprite(sheet.textures['start_heads-0']);
        this._icon.anchor.set(0, 1);
        this._fitIcon();

        const caption = new Text({ text: 'BALANCE', style: textStyle(24, COLORS.textMuted, { align: 'left' }) });
        caption.anchor.set(0, 1);
        caption.position.set(ICON_HEIGHT + 16, -52);

        this._value = new Text({ text: '—', style: textStyle(48, COLORS.text, { align: 'left' }) });
        this._value.anchor.set(0, 1);
        this._value.position.set(ICON_HEIGHT + 16, 6);

        content.addChild(this._icon, caption, this._value);
        this.scaler.setOriginalSize(DESIGN.width, DESIGN.height);
    }

    /**
     * Shows a balance the server sent. With animate, the number rolls from the current one to it
     * (it always ends exactly on the server's value). null = not known yet.
     */
    public setBalance(balance: number | null, animate: boolean = true): void {
        gsap.killTweensOf(this._shown);
        if (balance === null) {
            this._known = false;
            this._value.text = '—';
            return;
        }
        if (!animate || !this._known) {
            this._known = true;
            this._shown.value = balance;
            this._value.text = formatMoney(balance);
            return;
        }
        gsap.to(this._shown, {
            value: balance,
            duration: 0.5,
            ease: 'power1.out',
            onUpdate: () => { this._value.text = formatMoney(this._shown.value); },
            onComplete: () => { this._value.text = formatMoney(balance); },
        });
    }

    /** Replace the placeholder icon (asset alias or frame name). */
    public setIcon(textureName: string): void {
        this._icon.texture = Assets.get(textureName);
        this._fitIcon();
    }

    private _fitIcon(): void {
        this._icon.scale.set(ICON_HEIGHT / this._icon.texture.orig.height);
    }
}
