import { Container, Sprite, Graphics, Assets } from 'pixi.js';
import BaseScene from '../core/BaseScene';
import ScaledContainer from '../helpers/Scale/ScaledContainer';
import ScaledBitmapText from '../helpers/Scale/ScaledBitmapText';
import Button from '../helpers/Button';
import SpineAnimation from '../helpers/SpineAnimation';
import LoadAssets from '../utils/LoadAssets';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';

import assets from '../data/assets.json';

import sound from '../utils/Sound';

export default class PreloadScene extends BaseScene {
    private _background!: Graphics;
    private _assetsContainer!: ScaledContainer;
    private _continueButton!: Button;
    private _spineAnimation!: SpineAnimation;
    private _loadAssets: LoadAssets = new LoadAssets();

    private _backgroundColor: number = 0x33067a;

    public async init(): Promise<void> {
        await this._loadAssets.loadManifest(assets);
        await this._loadAssets.loadBundle('load-screen');
        this._createPreloadAssets();
    }

    private _createPreloadAssets(): void {
        const app = this.app;
        const background = new Graphics().rect(0, 0, app.screen.width, app.screen.height).fill(this._backgroundColor);
        this.addChild(background);
        this._background = background;

        const assetsContainer = new ScaledContainer();
        assetsContainer.scaler.setPortraitScreenPosition(0.5, 0.4);
        assetsContainer.scaler.setPortraitScreenSize(0.8, 0.3);
        assetsContainer.scaler.setLandscapeScreenPosition(0.5, 0.4);
        assetsContainer.scaler.setLandscapeScreenSize(0.5, 0.3);
        this.addChild(assetsContainer);
        this._assetsContainer = assetsContainer;

        const barAssetsContainer = new Container();
        assetsContainer.addChild(barAssetsContainer);

        const loadingText = new ScaledBitmapText({
            text: 'Loading assets...',
            style: {
                fontFamily: 'grobold',
                fontSize: 55,
                align: 'center',
            },
        });
        loadingText.anchor.set(0.5, 0.5);
        loadingText.y = -app.screen.height * 0.07;
        barAssetsContainer.addChild(loadingText);

        PlaneBasicAnimations.popObject(loadingText);

        const progressBar = new Sprite(Assets.get('progress_bar'));
        progressBar.anchor.set(0.5);
        progressBar.y = loadingText.y + progressBar.height * 1.3;
        barAssetsContainer.addChild(progressBar);
        loadingText.wrapText(progressBar.width * 0.8);

        const progressBarFill = new Sprite(Assets.get('progress_bar_fill'));
        progressBarFill.anchor.set(0.5);
        progressBarFill.y = progressBar.y;
        barAssetsContainer.addChild(progressBarFill);

        const rectMask = new Graphics().rect(0, 0, progressBar.width, progressBar.height).fill(0x000000);
        rectMask.x = progressBar.x - progressBar.width * 0.5;
        rectMask.y = progressBar.y - progressBar.height * 0.5;
        rectMask.scale.x = 0;
        barAssetsContainer.addChild(rectMask);
        progressBarFill.mask = rectMask;

        const startButton = new Button({
            texture: 'play_btn',
            textureScale: 0.8,
            text: 'Start Game',
            fontFamily: 'grobold',
            fontSize: 45,
            textOffset: { x: 0, y: -0.06 },
            enabled: false, // enabled once the game assets are loaded
            onClick: (button) => {
                button.enabled = false;
                this.sceneManager.changeScene('main');
            },
        });
        startButton.position.set(0, progressBar.y + progressBar.height * 2.2);
        startButton.scale.set(0);
        assetsContainer.addChild(startButton);
        this._continueButton = startButton;

        const spineData = {
            skeleton: 'european_json',
            atlas: 'european_atlas'
        };
        const spineAnimation = new SpineAnimation(0, 0, spineData);
        spineAnimation.playAnimation('angry', true);
        spineAnimation.scale.set(0.2);
        spineAnimation.setSkin('european_happy');
        this.addChild(spineAnimation);
        this._spineAnimation = spineAnimation;
        console.log('Spine Animation Loaded:', spineAnimation.getAnimations());
        console.log('Spine Skins Loaded:', spineAnimation.getSkins());

        this._assetsContainer.scaler.setOriginalSize(assetsContainer.width, assetsContainer.height);

        this._loadGameAssets(rectMask, barAssetsContainer);
    }

    private async _loadSounds(): Promise<void> {
        // allSettled: one missing/broken sound must not block the game.
        const results = await Promise.allSettled(assets.sounds.map(data => sound.loadSound(data.name, data.url)));
        results.forEach((result, i) => {
            if (result.status === 'rejected') {
                console.warn(`Sound "${assets.sounds[i].name}" could not be loaded, continuing without it.`);
            }
        });
    }

    private async _loadGameAssets(mask: Graphics, barAssetsContainer: Container): Promise<void> {
        await this._loadAssets.loadBundle('game-screen', (progress) => {
            if (!this.destroyed) mask.scale.x = progress;
        });
        await this._loadSounds();
        if (this.destroyed) return;
        PlaneBasicAnimations.popObject(this._continueButton);
        this._continueButton.enabled = true;
        PlaneBasicAnimations.fadeOut(barAssetsContainer, 1);
    }

    public resize(width: number, height: number): void {
        if (!this._background) return;
        this._background.clear().rect(0, 0, width, height).fill(this._backgroundColor);
        this._assetsContainer.scaler.resize(width, height);
        this._spineAnimation.position.set(width * 0.5, height * 0.5);
    }
}
