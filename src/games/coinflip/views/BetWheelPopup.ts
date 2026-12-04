import { Container, Graphics, Text } from 'pixi.js';
import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import ShapeButton from '../../../helpers/ShapeButton';
import PlaneBasicAnimations from '../../../utils/PlaneBasicAnimations';
import BetWheel from './BetWheel';
import { BET_LIMITS, BUTTON_STYLE, COLORS, OPTION_SELECTED_STYLE, textStyle } from './theme';

const PANEL = { width: 560, height: 1000, radius: 40 };
/** Quick jump size for the -/+ buttons. */
const QUICK_STEP = 50;
/** Quick buttons: small, at the right edge of the panel, clear of the wheel's drag area. */
const STEP_BUTTON = { width: 130, height: 68, right: 40 };

/**
 * Full-screen bet picker: dimmed backdrop + centred panel with the bet wheel, quick -50 / +50
 * buttons and a confirm button. The wheel shows smaller bets above and bigger ones below, so -50
 * sits above it and +50 below it: each button spins the wheel the way it points.
 * Tapping the backdrop cancels. Lives at the top of the scene (not inside the controls), so it
 * covers the whole screen in both orientations.
 */
export default class BetWheelPopup extends Container {
    public onConfirm?: (bet: number) => void;
    public onCancel?: () => void;

    private _backdrop: Graphics = new Graphics();
    private _panel: ScaledContainer = new ScaledContainer();
    private _panelContent: Container = new Container();
    private _wheel: BetWheel;

    constructor() {
        super();
        this.visible = false;

        this._backdrop.eventMode = 'static';
        this._backdrop.on('pointertap', () => this.cancel());
        this.addChild(this._backdrop);

        this._panel.scaler.setSizes({
            portraitPosition: { x: 0.5, y: 0.5 }, portraitSize: { x: 0.85, y: 0.8 },
            landscapePosition: { x: 0.5, y: 0.5 }, landscapeSize: { x: 0.5, y: 0.88 },
        });
        this._panel.scaler.setOriginalSize(PANEL.width, PANEL.height);
        this.addChild(this._panel);
        this._panel.addChild(this._panelContent);

        const background = new Graphics()
            .roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, PANEL.radius)
            .fill(COLORS.panel)
            .stroke({ color: COLORS.panelStroke, width: 4, alignment: 1 });
        background.eventMode = 'static'; // taps on the panel don't reach the backdrop
        this._panelContent.addChild(background);

        const title = new Text({ text: 'CHOOSE YOUR BET', style: textStyle(46) });
        title.anchor.set(0.5);
        title.y = -PANEL.height / 2 + 70;
        this._panelContent.addChild(title);

        this._wheel = new BetWheel(BET_LIMITS.min, BET_LIMITS.max);
        this._wheel.y = -40;
        this._panelContent.addChild(this._wheel);

        const wheelHalf = this._wheel.designSize.height / 2;
        const stepX = PANEL.width / 2 - STEP_BUTTON.right - STEP_BUTTON.width / 2;
        const minus = this._createStepButton(-QUICK_STEP);
        minus.position.set(stepX, this._wheel.y - wheelHalf - 50);
        const plus = this._createStepButton(QUICK_STEP);
        plus.position.set(stepX, this._wheel.y + wheelHalf + 50);
        this._panelContent.addChild(minus, plus);

        const confirm = new ShapeButton({
            width: 320, height: 104, radius: 30, style: BUTTON_STYLE,
            text: 'CONFIRM', textStyle: textStyle(48),
            onClick: () => this.confirm(),
        });
        confirm.y = PANEL.height / 2 - 95;
        this._panelContent.addChild(confirm);
    }

    private _createStepButton(delta: number): ShapeButton {
        return new ShapeButton({
            width: STEP_BUTTON.width, height: STEP_BUTTON.height, style: OPTION_SELECTED_STYLE,
            text: `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`, textStyle: textStyle(36),
            onClick: () => this._wheel.step(delta),
        });
    }

    public get isOpen(): boolean {
        return this.visible;
    }

    public open(currentBet: number): void {
        this._wheel.setValue(currentBet);
        this.visible = true;
        PlaneBasicAnimations.popObject(this._panelContent);
    }

    public confirm(): void {
        if (!this.visible) return;
        this.visible = false;
        this.onConfirm?.(this._wheel.value);
    }

    public cancel(): void {
        if (!this.visible) return;
        this.visible = false;
        this.onCancel?.();
    }

    public update(deltaMS: number): void {
        if (this.visible) this._wheel.update(deltaMS);
    }

    public resize(width: number, height: number): void {
        this._backdrop.clear().rect(0, 0, width, height).fill({ color: COLORS.backdrop, alpha: 0.7 });
        this._panel.scaler.resize(width, height);
    }
}
