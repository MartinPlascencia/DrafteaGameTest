import ScaledContainer from '../../../helpers/Scale/ScaledContainer';
import ShapeButton from '../../../helpers/ShapeButton';
import { CoinSide } from '../../../types/coinflip';
import BetControl from './BetControl';
import SideSelector from './SideSelector';
import { FLIP_STYLE, textStyle } from './theme';
import { TEXTS, LAYOUT } from '../../../data/coinflip/config';

/** Flip size and spacing (design units): layout.json "controls". gap: portrait row, columnGap: landscape column. */
const FLIP_DIAMETER = LAYOUT.controls.flipDiameter;
const GAP = LAYOUT.controls.gap;
const COLUMN_GAP = LAYOUT.controls.columnGap;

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

    constructor(side: CoinSide | null, bet: number) {
        super();
        this.flipButton = new ShapeButton({
            shape: 'circle', width: FLIP_DIAMETER, style: FLIP_STYLE, instant: true,
            text: TEXTS.flip, textStyle: textStyle(88), textMaxWidth: 0.7,
        });
        this.betControl = new BetControl(bet);
        this.sideSelector = new SideSelector(side);
        // Side selector last: its dropdown must draw above the other buttons.
        this.addChild(this.flipButton, this.betControl, this.sideSelector);

        this.scaler.setSizes(LAYOUT.controls.screen);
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
            const halfHeight = Math.max(flipRadius, bet.top, bet.bottom, side.height / 2);
            this.scaler.setOriginalSize(2 * halfWidth, 2 * halfHeight);
        } else {
            this.sideSelector.position.set(0, -(flipRadius + COLUMN_GAP + side.height / 2));
            // The multiplier block sits between FLIP and the bet button.
            this.betControl.position.set(0, flipRadius + COLUMN_GAP + bet.top);
            // Opens to the left: there is free space there, and it never covers FLIP below.
            this.sideSelector.setDirection('left');
            const halfWidth = Math.max(side.width / 2, flipRadius, bet.halfWidth);
            const halfHeight = Math.max(flipRadius + COLUMN_GAP + side.height, flipRadius + COLUMN_GAP + bet.top + bet.bottom);
            this.scaler.setOriginalSize(2 * halfWidth, 2 * halfHeight);
        }
    }
}
