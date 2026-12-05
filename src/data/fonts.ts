import { TextStyleOptions } from 'pixi.js';

/**
 * Font names used by the game, in one place so switching fonts is a one-line change.
 * Web fonts are loaded in the load-screen bundle (assets.json) under the family name given in
 * their "data.family", and that family name is what Text styles use.
 */
export const FONTS = {
    /** public/assets/fonts/AnaloguePro-Black.woff2 */
    main: 'Analogue Pro Black',
} as const;

/**
 * Base style for the game's text. Spread it into a Text style and add size, color, etc.
 *
 * The font has no italic file, so the browser slants the regular one. The padding gives the slanted
 * glyphs and the shadow room, otherwise their right / bottom edge can be clipped.
 */
export const MAIN_TEXT_STYLE: Partial<TextStyleOptions> = {
    fontFamily: FONTS.main,
    fontStyle: 'italic',
    padding: 10,
    // Small soft shadow down and to the right (angle is measured from +x, and +y points down).
    dropShadow: {
        color: 0x000000,
        alpha: 0.45,
        angle: Math.PI / 4,
        distance: 10,
        blur: 5,
    },
};
