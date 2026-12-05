import { ParticlesData, UIAssetConfig } from '../../types/game';
import texts from './texts.json';
import effects from './effects.json';
import layout from './layout.json';
import game from './game.json';

/**
 * Typed access to the coin flip's JSON config, so code reads values from data instead of constants:
 *  - texts.json:   everything the player reads
 *  - effects.json: timings, speeds and effect strengths
 *  - layout.json:  where things sit on screen (UIAssetConfig) and control spacing
 *  - game.json:    client-side rules (bet range offered, quick step)
 * A key the code expects but the JSON lacks is a type error at build time.
 */

export const TEXTS = texts;
export const EFFECTS = effects;
export const GAME = game;

type Layout = typeof layout & {
    coin: UIAssetConfig, balance: UIAssetConfig, toast: UIAssetConfig, betPicker: UIAssetConfig,
    winScreen: UIAssetConfig, connectionBanner: UIAssetConfig, connectionPanel: UIAssetConfig,
    controls: typeof layout.controls & { screen: UIAssetConfig },
};
export const LAYOUT: Layout = layout as Layout;

export type SplashConfig = typeof effects.splashes.multiplier;

/** Replaces {key} placeholders: fillText('x{multiplier}', { multiplier: '1.95' }) -> 'x1.95'. */
export function fillText(template: string, values: Record<string, string | number>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/** A splash from the JSON, sized for a target drawn at `scale` on screen. */
export function splashData(config: SplashConfig, scale: number): ParticlesData {
    const size = { from: config.size.from * scale, to: config.size.to * scale };
    return {
        id: config.id,
        type: 'image',
        speed: config.speed * scale,
        numberOfParticles: config.numberOfParticles,
        ignoreGravity: config.ignoreGravity,
        scale: { portrait: size, landscape: size },
        disappearSeconds: config.disappearSeconds,
    };
}
