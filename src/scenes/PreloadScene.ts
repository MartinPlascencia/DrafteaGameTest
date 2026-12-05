import { Container, Sprite, Graphics, Assets } from 'pixi.js';
import BaseScene from '../core/BaseScene';
import GradientBackground from '../helpers/GradientBackground';
import { BRAND_COLORS } from '../data/colors';
import ScaledContainer from '../helpers/Scale/ScaledContainer';
import { UIAssetConfig } from '../types/game';
import ScaledSprite from '../helpers/Scale/ScaledSprite';
import ScaledText from '../helpers/Scale/ScaledText';
import Button from '../helpers/Button';
import LoadAssets from '../utils/LoadAssets';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';
import { MAIN_TEXT_STYLE } from '../data/fonts';

import assets from '../data/assets.json';

import sound from '../utils/Sound';
import startupTimings from '../utils/StartupTimings';
import { enterFullscreenOnPhones } from '../utils/Fullscreen';

/**
 * Where each group sits on screen and how much of it it may take (fractions of the screen), per orientation.
 * Each group keeps its proportions: it scales to the largest size that fits its box.
 */
const SCREEN_LAYOUT: Record<'logo' | 'bar' | 'button', UIAssetConfig> = {
    logo: {
        portraitPosition: { x: 0.5, y: 0.16 }, portraitSize: { x: 0.7, y: 0.12 },
        landscapePosition: { x: 0.5, y: 0.16 }, landscapeSize: { x: 0.35, y: 0.16 },
    },
    bar: {
        portraitPosition: { x: 0.5, y: 0.5 }, portraitSize: { x: 0.85, y: 0.2 },
        landscapePosition: { x: 0.5, y: 0.5 }, landscapeSize: { x: 0.65, y: 0.35 },
    },
    button: {
        portraitPosition: { x: 0.5, y: 0.8 }, portraitSize: { x: 0.6, y: 0.12 },
        landscapePosition: { x: 0.5, y: 0.83 }, landscapeSize: { x: 0.3, y: 0.18 },
    },
};

/** Positions inside the bar group, in design units (the bar art is 900 x 107, centred on 0,0). */
const BAR_LAYOUT = {
    textY: -105,
    designWidth: 900,
    designHeight: 220,
};

export default class PreloadScene extends BaseScene {
    private _background!: GradientBackground;
    private _logo!: ScaledSprite;
    private _barContainer!: ScaledContainer;
    private _buttonContainer!: ScaledContainer;
    private _continueButton!: Button;
    private _barAssets!: Container;
    private _progressMask!: Graphics;
    private _loadAssets: LoadAssets = new LoadAssets();

    public async init(): Promise<void> {
        await this._loadAssets.loadManifest(assets);
        await this._loadAssets.loadBundle('load-screen');
        this._createPreloadAssets();
        startupTimings.mark('loading-screen-visible');
    }

    private _createPreloadAssets(): void {
        this._createBackground();
        this._createLogo();

        this._createLoadingBar();
        this._createStartButton();
        this._loadGameAssets();
    }

    /** "Loading..." + bar, in its own scaled group centred on the screen. */
    private _createLoadingBar(): void {
        const barContainer = new ScaledContainer();
        barContainer.scaler.setSizes(SCREEN_LAYOUT.bar);
        barContainer.scaler.setOriginalSize(BAR_LAYOUT.designWidth, BAR_LAYOUT.designHeight);
        this.addChild(barContainer);
        this._barContainer = barContainer;

        // Inner container: it is what fades out, so the scaled group itself is never touched by tweens.
        const barAssetsContainer = new Container();
        barContainer.addChild(barAssetsContainer);
        this._barAssets = barAssetsContainer;

        const loadingText = new ScaledText({
            text: 'LOADING...',
            style: {
                ...MAIN_TEXT_STYLE,
                fontSize: 56,
                fill: 0xffffff,
                align: 'center',
            },
        });
        loadingText.anchor.set(0.5, 0.5);
        loadingText.y = BAR_LAYOUT.textY;
        barAssetsContainer.addChild(loadingText);

        PlaneBasicAnimations.popObject(loadingText);

        const progressBar = new Sprite(Assets.get('loading_bar_frame'));
        progressBar.anchor.set(0.5);
        barAssetsContainer.addChild(progressBar);
        loadingText.wrapText(progressBar.width * 0.8);

        // The fill is trimmed inside a frame-sized canvas, so it lines up with the frame as is.
        const progressBarFill = new Sprite(Assets.get('draftea-loading-fill'));
        progressBarFill.anchor.set(0.5);
        progressBarFill.y = progressBar.y;
        barAssetsContainer.addChild(progressBarFill);

        // The mask covers only the visible part of the fill, so progress 0..1 maps to empty..full.
        const fillTexture = progressBarFill.texture;
        const trim = fillTexture.trim ?? { x: 0, y: 0, width: fillTexture.orig.width, height: fillTexture.orig.height };
        const rectMask = new Graphics().rect(0, 0, trim.width, trim.height).fill(0x000000);
        rectMask.x = progressBarFill.x - fillTexture.orig.width * 0.5 + trim.x;
        rectMask.y = progressBarFill.y - fillTexture.orig.height * 0.5 + trim.y;
        rectMask.scale.x = 0;
        barAssetsContainer.addChild(rectMask);
        progressBarFill.mask = rectMask;
        this._progressMask = rectMask;
    }

    /** Start button, in its own scaled group at the bottom centre. */
    private _createStartButton(): void {
        // The button pops in by animating its own scale, so the scaler goes on a wrapper around it.
        const buttonContainer = new ScaledContainer();
        buttonContainer.scaler.setSizes(SCREEN_LAYOUT.button);
        this.addChild(buttonContainer);
        this._buttonContainer = buttonContainer;

        const startButton = new Button({
            texture: 'draftea-continue-button',
            text: 'START',
            fontFamily: MAIN_TEXT_STYLE.fontFamily as string,
            fontSize: 70,
            bitmapFont: false,
            textColor: 0xffffff,
            textStyle: MAIN_TEXT_STYLE,
            textMaxWidth: 0.75,
            sound: 'flip_coin', // already loaded for the game; the click loads after START
            enabled: false, // enabled once the game assets are loaded
            onClick: (button) => {
                button.enabled = false;
                enterFullscreenOnPhones();
                this.sceneManager.changeScene('main');
            },
        });
        buttonContainer.addChild(startButton);
        // Measured before hiding it: the button's size at scale 1 is what the scaler fits to the screen.
        buttonContainer.scaler.setOriginalSize(startButton.width, startButton.height);
        startButton.scale.set(0);
        this._continueButton = startButton;
    }

    private _createBackground(): void {
        this._background = new GradientBackground(BRAND_COLORS.preloadBackground);
        this._background.resize(this.app.screen.width, this.app.screen.height);
        this.addChild(this._background);
    }

    private _createLogo(): void {
        const logo = new ScaledSprite(Assets.get('draftea_logo'));
        logo.anchor.set(0.5);
        logo.scaler.setOriginalSize(logo.texture.width, logo.texture.height);
        logo.scaler.setSizes(SCREEN_LAYOUT.logo);
        this.addChild(logo);
        this._logo = logo;
    }

    /**
     * Sounds loaded before START: the brief's required flip, land and win sounds (cut down to mono,
     * ~37 kB together), so they are ready from the first tap on. The START button plays the flip
     * sound, so the click (other buttons) and the celebration sounds load after START.
     */
    private static readonly CRITICAL_SOUNDS = ['flip_coin', 'coin_land', 'coin_win'];

    private static async _loadSounds(names: string[]): Promise<void> {
        const list = assets.sounds.filter(data => names.includes(data.name));
        // allSettled: one missing/broken sound must not block the game.
        const results = await Promise.allSettled(list.map(data => sound.loadSound(data.name, data.url)));
        results.forEach((result, i) => {
            if (result.status === 'rejected') {
                console.warn(`Sound "${list[i].name}" could not be loaded, continuing without it.`);
            }
        });
    }

    /**
     * First interactive as soon as possible: START waits only for what the game screen shows right
     * away (game-screen bundle + the flip, land and win sounds). The rest (game sounds, the win screen's coin burst)
     * starts loading the moment START is ready, in the background, so it never competes with the
     * critical path. It keeps loading after this scene is gone (Assets / Howler are global).
     */
    private async _loadGameAssets(): Promise<void> {
        await Promise.all([
            this._loadAssets.loadBundle('game-screen', (progress) => {
                if (!this.destroyed) this._progressMask.scale.x = progress;
            }),
            PreloadScene._loadSounds(PreloadScene.CRITICAL_SOUNDS),
        ]);
        if (this.destroyed) return;
        PlaneBasicAnimations.popObject(this._continueButton);
        this._continueButton.enabled = true;
        startupTimings.mark('start-tappable');
        PlaneBasicAnimations.fadeOut(this._barAssets, 1);
        PreloadScene._loadInBackground(this._loadAssets);
    }

    /** Non-critical assets, after START is ready. Failures only cost an effect or a sound, never the game. */
    private static _loadInBackground(loader: LoadAssets): void {
        const later = assets.sounds.map(data => data.name).filter(name => !PreloadScene.CRITICAL_SOUNDS.includes(name));
        Promise.all([
            loader.loadBundle('game-extras').catch(error => console.warn('Background bundle failed:', error)),
            PreloadScene._loadSounds(later),
        ]).then(() => {
            startupTimings.mark('background-assets-loaded');
            startupTimings.print();
        });
    }

    public resize(width: number, height: number): void {
        if (!this._background) return;
        this._background.resize(width, height);
        this._logo.scaler.resize(width, height);
        this._barContainer.scaler.resize(width, height);
        this._buttonContainer.scaler.resize(width, height);
    }

}
