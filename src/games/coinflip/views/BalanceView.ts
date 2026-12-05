import { Assets, Container, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import { COLORS, formatMoney, textStyle } from './theme';
import { TEXTS } from '../../../data/coinflip/config';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';

const ICON_HEIGHT = 80;
const DESIGN = { width: 420, height: 100 };

/**
 * Balance, bottom left. Its origin is its bottom-left corner, so the scaler's screen position is
 * where that corner goes. Only shows numbers the server sent (setBalance(null) = not known yet).
 *
 * Icon: the wallet, frame 'draftea-wallet-purple-glow' of game_atlas.
 */
export default class BalanceView extends ScaledContainer {
    private _icon: Sprite;
    /** Everything drawn; wiggled instead of the view itself (its scale belongs to the screen scaler). */
    private _content: Container;
    /** Invisible point at the wallet's centre: where flying coins land. */
    private _coinTarget: Container = new Container();
    private _value: Text;
    /** What the text shows right now (it rolls toward the latest server balance). */
    private _shown = { value: 0 };
    private _known: boolean = false;

    constructor() {
        super();
        const content = new Container();
        this._content = content;
        this.addChild(content);

        this._icon = new Sprite(Assets.get<Texture>('draftea-wallet-purple-glow'));
        this._icon.anchor.set(0, 1);
        this._fitIcon();

        const caption = new Text({ text: TEXTS.balanceCaption, style: textStyle(24, COLORS.textMuted, { align: 'left' }) });
        caption.anchor.set(0, 1);
        caption.position.set(ICON_HEIGHT + 16, -52);

        this._value = new Text({ text: '—', style: textStyle(48, COLORS.text, { align: 'left' }) });
        this._value.anchor.set(0, 1);
        this._value.position.set(ICON_HEIGHT + 16, 6);

        content.addChild(this._icon, caption, this._value);
        // The icon is anchored at its bottom-left corner (0, 0): its centre is half its size up and right.
        this._coinTarget.position.set(ICON_HEIGHT / 2, -ICON_HEIGHT / 2);
        content.addChild(this._coinTarget);
        this.scaler.setOriginalSize(DESIGN.width, DESIGN.height);
    }

    /**
     * Shows a balance the server sent. With animate, the number rolls from the current one to it
     * (it always ends exactly on the server's value). null = not known yet.
     */
    /** A quick wiggle (e.g. coins arriving). Restarts cleanly if called again mid-wiggle. */
    public wiggle(): void {
        gsap.killTweensOf(this._content.scale);
        this._content.scale.set(1);
        PlaneBasicAnimations.wiggleObject(this._content, 0.15, 1.15);
    }

    /** Where coins flying into the balance should land (the wallet's centre). */
    public get coinTarget(): Container {
        return this._coinTarget;
    }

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
