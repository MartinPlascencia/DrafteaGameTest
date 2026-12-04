import { DestroyOptions, FillGradient, Graphics } from 'pixi.js';

export type GradientConfig = {
    /** 'horizontal': from = left, to = right. 'vertical': from = top, to = bottom. */
    direction: 'horizontal' | 'vertical',
    from: number,
    to: number,
};

/**
 * Full-screen two-color gradient. Call resize() from the scene's resize.
 *
 *   const background = new GradientBackground(BRAND_COLORS.mainBackground);
 *   this.addChild(background);
 */
export default class GradientBackground extends Graphics {
    private _gradient: FillGradient;

    constructor(config: GradientConfig) {
        super();
        // textureSpace 'local': 0..1 across the shape, so the gradient stretches with any screen size.
        this._gradient = new FillGradient({
            type: 'linear',
            start: { x: 0, y: 0 },
            end: config.direction === 'horizontal' ? { x: 1, y: 0 } : { x: 0, y: 1 },
            colorStops: [
                { offset: 0, color: config.from },
                { offset: 1, color: config.to },
            ],
            textureSpace: 'local',
        });
    }

    public resize(width: number, height: number): void {
        this.clear().rect(0, 0, width, height).fill(this._gradient);
    }

    public destroy(options?: DestroyOptions): void {
        this._gradient.destroy();
        super.destroy(options);
    }
}
