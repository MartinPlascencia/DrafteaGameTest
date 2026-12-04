import { Ticker } from 'pixi.js';
import BaseScene from '../core/BaseScene';
import SplashParticles from '../utils/SplashParticles';
import ObjectsSender from '../utils/ObjectsSender';

// import eventsSystem from '../utils/EventsSystem';

export default class MainScene extends BaseScene {
    private _objectsSender!: ObjectsSender;
    private _splashParticles!: SplashParticles;

    public init(): void {
        this._createObjectsSender();
        this._createSplashParticles();
        this._addEvents();
        this._startGame();
    }

    private _addEvents(): void {
        // Declare handlers as arrow-function properties so off() receives the same reference:
        //   private _onFinishGame = () => { ... };
        // eventsSystem.on('finishGame', this._onFinishGame);
        // Remember to remove it in onExit().
    }

    public update(ticker: Ticker): void {
        this._splashParticles.updateParticles(ticker.deltaTime);
    }

    private _startGame(): void {

    }

    private _createObjectsSender(): void {
        this._objectsSender = new ObjectsSender();
        this.addChild(this._objectsSender);
    }

    private _createSplashParticles(): void {
        this._splashParticles = new SplashParticles();
        this.addChild(this._splashParticles);
    }

    public resize(width: number, height: number): void {
        this._objectsSender.resize(width, height);
    }

    public onExit(): void {
        // eventsSystem.off('finishGame', this._onFinishGame);
    }
}
