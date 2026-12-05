import { Assets, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import ShapeButton from '../../../helpers/ShapeButton';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import { ConnectionStatus } from '../RoundController';
import { BUTTON_STYLE, COLORS, textStyle } from './theme';
import { TEXTS, EFFECTS, LAYOUT } from '../../../data/coinflip/config';

const BANNER = { width: 520, height: 90 };
/** Rotating arrow in the banner: its ring is a bit left of the image centre (the head sticks out right). */
const ARROW = { size: 66, anchorX: 0.46, anchorY: 0.51, secondsPerTurn: EFFECTS.connectionArrow.secondsPerTurn };
const PANEL = { width: 640, height: 460 };

/** Blocking panel texts per status: texts.json "connection". */
const BLOCKING: Partial<Record<ConnectionStatus, { title: string, message: string, button: string }>> = {
    replaced: TEXTS.connection.replaced,
    failed: TEXTS.connection.failed,
};

/**
 * Connection state on screen:
 *  - connecting / reconnecting: a small banner at the top with a rotating arrow. It doesn't block
 *    anything (a coin in the air keeps spinning; the round resumes from the server's welcome).
 *  - replaced / failed: a blocking panel with one action (PLAY HERE / RETRY).
 */
export default class ConnectionStatusView extends Container {
    /** The panel's button was pressed (take the session back / retry). */
    public onAction?: (status: ConnectionStatus) => void;

    private _status: ConnectionStatus = 'ready';
    private _loading: boolean = false;
    private _banner: ScaledContainer = new ScaledContainer();
    private _bannerText: Text;
    private _bannerArrow: Sprite;
    private _blocker: Container = new Container();
    private _backdrop: Graphics = new Graphics();
    private _panel: ScaledContainer = new ScaledContainer();
    private _panelContent: Container = new Container();
    private _title: Text;
    private _message: Text;
    private _button: ShapeButton;

    constructor() {
        super();

        // Banner
        this._banner.eventMode = 'none';
        this._banner.scaler.setOriginalSize(BANNER.width, BANNER.height);
        this._banner.scaler.setSizes(LAYOUT.connectionBanner);
        const pill = new Graphics()
            .roundRect(-BANNER.width / 2, -BANNER.height / 2, BANNER.width, BANNER.height, BANNER.height / 2)
            .fill({ color: COLORS.panel, alpha: 0.92 })
            .stroke({ color: COLORS.panelStroke, width: 3, alignment: 1 });
        this._bannerArrow = new Sprite(Assets.get<Texture>('draftea-loading-arrow')); // game_atlas
        this._bannerArrow.anchor.set(ARROW.anchorX, ARROW.anchorY);
        this._bannerArrow.scale.set(ARROW.size / this._bannerArrow.texture.orig.height);
        this._bannerArrow.x = -BANNER.width / 2 + 58;
        this._bannerText = new Text({ text: '', style: textStyle(38) });
        this._bannerText.anchor.set(0.5);
        this._bannerText.x = 20;
        this._banner.addChild(pill, this._bannerArrow, this._bannerText);
        this._banner.visible = false;
        this.addChild(this._banner);

        // Blocking panel
        this._backdrop.eventMode = 'static'; // blocks the game underneath
        this._panel.scaler.setOriginalSize(PANEL.width, PANEL.height);
        this._panel.scaler.setSizes(LAYOUT.connectionPanel);
        const panelBackground = new Graphics()
            .roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, 40)
            .fill(COLORS.panel)
            .stroke({ color: COLORS.panelStroke, width: 4, alignment: 1 });
        this._title = new Text({ text: '', style: textStyle(56) });
        this._title.anchor.set(0.5);
        this._title.y = -150;
        this._message = new Text({ text: '', style: textStyle(36, COLORS.textMuted) });
        this._message.anchor.set(0.5);
        this._message.y = -30;
        this._button = new ShapeButton({
            width: 340, height: 110, radius: 30, style: BUTTON_STYLE,
            text: '', textStyle: textStyle(52),
            onClick: () => this.onAction?.(this._status),
        });
        this._button.y = 130;
        this._panelContent.addChild(panelBackground, this._title, this._message, this._button);
        this._panel.addChild(this._panelContent);
        this._blocker.addChild(this._backdrop, this._panel);
        this._blocker.visible = false;
        this.addChild(this._blocker);
    }

    /**
     * Something the player is waiting for is still loading (the flip animation): the same banner
     * with the spinning arrow shows "Loading...". A connection message takes priority over it.
     */
    public setLoading(loading: boolean): void {
        if (loading === this._loading) return;
        this._loading = loading;
        this._refreshBanner();
    }

    public setStatus(status: ConnectionStatus): void {
        if (status === this._status) return;
        this._status = status;
        this._refreshBanner();
        this._refreshBlocker(status);
    }

    private _refreshBanner(): void {
        const connectionBanner = this._status === 'connecting' || this._status === 'reconnecting';
        const showBanner = connectionBanner || this._loading;
        this._bannerText.text = this._status === 'connecting' ? TEXTS.connection.connecting
            : this._status === 'reconnecting' ? TEXTS.connection.reconnecting
            : TEXTS.connection.loading;
        if (showBanner && !this._banner.visible) {
            this._banner.visible = true;
            gsap.killTweensOf(this._bannerArrow);
            this._bannerArrow.rotation = 0;
            // Clockwise, like the arrow points, forever until the banner hides.
            gsap.to(this._bannerArrow, { rotation: Math.PI * 2, duration: ARROW.secondsPerTurn, ease: 'none', repeat: -1 });
        } else if (!showBanner && this._banner.visible) {
            this._banner.visible = false;
            gsap.killTweensOf(this._bannerArrow);
        }
    }

    private _refreshBlocker(status: ConnectionStatus): void {
        const blocking = BLOCKING[status];
        if (blocking) {
            this._title.text = blocking.title;
            this._message.text = blocking.message;
            this._button.text = blocking.button;
            this._button.enabled = true;
            if (!this._blocker.visible) {
                this._blocker.visible = true;
                PlaneBasicAnimations.popObject(this._panelContent);
            }
        } else {
            this._blocker.visible = false;
        }
    }

    public resize(width: number, height: number): void {
        this._backdrop.clear().rect(0, 0, width, height).fill({ color: COLORS.backdrop, alpha: 0.75 });
        this._banner.scaler.resize(width, height);
        this._panel.scaler.resize(width, height);
    }
}
