import { Spine, AnimationStateListener } from '@esotericsoftware/spine-pixi-v8';
import { Container } from 'pixi.js';

export default class SpineAnimation extends Container {
    private _spineAnimation!: Spine;
    constructor(x: number, y: number, spineData: {skeleton: string, atlas: string}) {
        super();
        this.position.set(x, y);
        this._spineAnimation = Spine.from(spineData);
        this.addChild(this._spineAnimation);
    }

    public playAnimation(animationName: string, loop: boolean = false): void {
        this._spineAnimation.state.setAnimation(0, animationName, loop);
    }

    public addAnimation(animationName: string, loop: boolean = false): void {
        this._spineAnimation.state.addAnimation(0, animationName, loop);
    }

    public stopAnimation(): void {
        this._spineAnimation.state.clearTracks();
    }

    public waitForAnimationEnd(): Promise<void> {
        return new Promise((resolve) => {
            // Remove only this listener, not every listener on the animation state.
            const listener: AnimationStateListener = {
                complete: () => {
                    this._spineAnimation.state.removeListener(listener);
                    resolve();
                }
            };
            this._spineAnimation.state.addListener(listener);
        });
    }

    public addSlotContainer(slotName: string, container: Container): void {
        this._spineAnimation.addSlotObject(slotName, container);
    }

    public setSkin(skinName: string): void {
        this._spineAnimation.skeleton.setSkinByName(skinName);
        this._spineAnimation.skeleton.setSlotsToSetupPose();
    }

    public get spineAnimation(): Spine {
        return this._spineAnimation;
    }

    public getAnimations(): string[] {
        return this._spineAnimation.skeleton.data.animations.map(animation => animation.name);
    }

    public getSkins(): string[] {
        return this._spineAnimation.skeleton.data.skins.map(skin => skin.name);
    }
}