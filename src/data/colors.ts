import { GradientConfig } from '../helpers/GradientBackground';

const PURPLE = 0x5a12c4;
const BLACK = 0x000000;

/** Brand colors shared by every scene. */
export const BRAND_COLORS = {
    /** Loading screen: black on the left to purple on the right. */
    preloadBackground: { direction: 'horizontal', from: BLACK, to: PURPLE } as GradientConfig,
    /** Game screen: purple at the top to black at the bottom. */
    mainBackground: { direction: 'vertical', from: PURPLE, to: BLACK } as GradientConfig,
};
