import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import ShapeButton from '../../../helpers/ShapeButton';
import { CoinSide } from '../../../types/coinflip';
import BetControl from './BetControl';
import SideSelector from './SideSelector';
import { FLIP_STYLE, textStyle } from './theme';

const FLIP_DIAMETER = 280;
const GAP = 50;

export type ControlsLayout = 'row' | 'column';

/**
 * Side selector, flip button and bet control.
 *  - 'row' (portrait): side | FLIP | bet (multiplier above the bet button)
 *  - 'column' (landscape): side above, FLIP, bet below
 * The flip button is always at the origin, so the scaler's screen position is where FLIP goes.
 */
export default class ControlsPanel extends ScaledContainer {
    public readonly sideSelector: SideSelector;
    public readonly flipButton: ShapeButton;
    public readonly betControl: BetControl;

    private _layout: ControlsLayout | null = null;

    constructor(side: CoinSide, bet: number) {
        super();
        this.flipButton = new ShapeButton({
            shape: 'circle', width: FLIP_DIAMETER, style: FLIP_STYLE, instant: true,
            text: 'FLIP', textStyle: textStyle(88), textMaxWidth: 0.7,
        });
        this.betControl = new BetControl(bet);
        this.sideSelector = new SideSelector(side);
        // Side selector last: its dropdown must draw above the other buttons.
        this.addChild(this.flipButton, this.betControl, this.sideSelector);

        this.scaler.setSizes({
            // Portrait: as wide as the screen allows (the row is width-bound on phones).
            portraitPosition: { x: 0.5, y: 0.75 }, portraitSize: { x: 0.92, y: 0.25 },
            // Landscape: right side, clear of the coin (centre 0.45) and inside the right edge.
            landscapePosition: { x: 0.8, y: 0.5 }, landscapeSize: { x: 0.36, y: 0.7 },
        });
    }

    /** Locks / unlocks every control (e.g. while the coin is in the air). */
    public setEnabled(enabled: boolean): void {
        this.flipButton.enabled = enabled;
        this.betControl.enabled = enabled;
        this.sideSelector.enabled = enabled;
    }

    public get layoutMode(): ControlsLayout | null {
        return this._layout;
    }

    /** Arranges the buttons and updates the design size the scaler fits to the screen. */
    public setLayout(layout: ControlsLayout): void {
        if (layout === this._layout) return;
        this._layout = layout;
        const side = this.sideSelector.designSize;
        const bet = this.betControl.extents;
        const flipRadius = FLIP_DIAMETER / 2;

        if (layout === 'row') {
            this.sideSelector.position.set(-(flipRadius + GAP + side.width / 2), 0);
            this.betControl.position.set(flipRadius + GAP + bet.halfWidth, 0);
            this.sideSelector.setDirection('up');
            const halfWidth = flipRadius + GAP + Math.max(side.width, 2 * bet.halfWidth);
            const halfHeight = Math.max(flipRadius, bet.top, side.height / 2);
            this.scaler.setOriginalSize(2 * halfWidth, 2 * halfHeight);
        } else {
            this.sideSelector.position.set(0, -(flipRadius + GAP + side.height / 2));
            // The multiplier block sits between FLIP and the bet button.
            this.betControl.position.set(0, flipRadius + GAP + bet.top);
            this.sideSelector.setDirection('down');
            const halfWidth = Math.max(side.width / 2, flipRadius, bet.halfWidth);
            const halfHeight = Math.max(flipRadius + GAP + side.height, flipRadius + GAP + bet.top + bet.bottom);
            this.scaler.setOriginalSize(2 * halfWidth, 2 * halfHeight);
        }
    }
}
