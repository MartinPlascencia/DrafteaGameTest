import { Container, Graphics, Sprite, Assets } from 'pixi.js';
import gsap from 'gsap';
export default class MaskImage extends Container {
    private _backImage!: Sprite;
    private _maskImage!: Sprite;
    private _mask!: Graphics;
    private _objective: number = 0;
    private _maskWidth: number = 0;
    private _initialPositionX: number = 0;
    constructor(maskImageID: string, backImageID?: string) {
        super();
        backImageID && this._createBackImage(backImageID);
        this._createMaskImage(maskImageID);
        this._applyMask();
    }

    public addProgress(numberToFill: number, finish: boolean = false): void {
        if (this._objective <= 0) return;
        console.log('MaskImage addProgress:', numberToFill, this._objective);
        gsap.killTweensOf(this._mask);
        if (finish) {
            gsap.to(this._mask, { x: this._initialPositionX + this._maskImage.width, duration: 0.5 });
        } else {
            gsap.to(this._mask, { x: this._initialPositionX+ this._maskWidth * (numberToFill / this._objective), duration: 0.5 });
        }
        

    }

    public setObjective(objective: number, imageWidth: number = 1): void {
        this._objective = objective;
        this._maskWidth = this._maskImage.width * imageWidth;
        this._mask.x = -this._maskImage.width * 1.5;
        this._initialPositionX = this._mask.x;
    }

    private _createBackImage(imageID: string): void {
        this._backImage = new Sprite(Assets.get(imageID));
        this._backImage.anchor.set(0.5);
        this.addChild(this._backImage);
    }

    private _createMaskImage(imageID: string): void {
        this._maskImage = new Sprite(Assets.get(imageID));
        this._maskImage.anchor.set(0.5);
        this.addChild(this._maskImage);
    }

    private _applyMask(): void {
        this._mask = new Graphics().rect(0, -this._maskImage.height * 0.5, this._maskImage.width, this._maskImage.height).fill(0xffffff);
        this._maskImage.mask = this._mask;
        this.addChild(this._mask);
    }


}