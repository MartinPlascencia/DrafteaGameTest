import { TextStyleOptions } from 'pixi.js';
import { MAIN_TEXT_STYLE } from '../../../data/fonts';
import { ShapeStyle } from '../../../helpers/ShapeButton';
import { GAME } from '../../../data/coinflip/config';

/** Colors of the coin flip UI, in one place. */
export const COLORS = {
    text: 0xffffff,
    textMuted: 0xc9b3ff,
    multiplier: 0xffd34d,
    button: 0x7a22e6,
    buttonStroke: 0xc68cff,
    flip: 0xa12cff,
    flipStroke: 0xffffff,
    panel: 0x1c0a3d,
    panelStroke: 0x8a4dff,
    selected: 0x7a22e6,
    backdrop: 0x000000,
};

export const BUTTON_STYLE: ShapeStyle = { fill: COLORS.button, stroke: { color: COLORS.buttonStroke, width: 4 } };
export const FLIP_STYLE: ShapeStyle = { fill: COLORS.flip, stroke: { color: COLORS.flipStroke, width: 6 } };
export const OPTION_STYLE: ShapeStyle = { fill: COLORS.panel, stroke: { color: COLORS.panelStroke, width: 2, alpha: 0.6 } };
export const OPTION_SELECTED_STYLE: ShapeStyle = { fill: COLORS.selected, stroke: { color: COLORS.buttonStroke, width: 3 } };

/** Text style for the UI: the game font + size/color. */
export function textStyle(fontSize: number, fill: number = COLORS.text, extra: Partial<TextStyleOptions> = {}): Partial<TextStyleOptions> {
    return { ...MAIN_TEXT_STYLE, fontSize, fill, align: 'center', ...extra };
}

/** Bets the picker offers: game.json "betLimits" (the server accepts 1 to 5000). */
export const BET_LIMITS = GAME.betLimits;

/** Display format for money: 1234.5 -> "1,234.50". The number itself always comes from the server. */
export function formatMoney(value: number): string {
    return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
