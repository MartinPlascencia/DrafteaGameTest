import { Assets, Container, Graphics, Sprite, Texture, Ticker } from 'pixi.js';
import gsap from 'gsap';
import BaseScene from '../core/BaseScene';
import GradientBackground from '../helpers/GradientBackground';
import { BRAND_COLORS } from '../data/colors';
import ScaledContainer from '../helpers/Scale/ScaledContainer';
import SplashParticles from '../utils/SplashParticles';
import ObjectsSender from '../utils/ObjectsSender';
import ConfettiEmitter from '../utils/ConfettiEmitter';
import CoinView from '../games/coinflip/views/CoinView';
import ControlsPanel from '../games/coinflip/views/ControlsPanel';
import BalanceView from '../games/coinflip/views/BalanceView';
import BetWheelPopup from '../games/coinflip/views/BetWheelPopup';
import { CoinSide, Quote, Round } from '../types/coinflip';
import { ParticlesData } from '../types/game';
import coinFlipGame from '../games/coinflip/CoinFlipGame';
import RoundController, { ConnectionStatus, Notice, PresentInfo } from '../games/coinflip/RoundController';
import WinScreen from '../games/coinflip/views/WinScreen';
import MessageToast from '../games/coinflip/views/MessageToast';
import ConnectionStatusView from '../games/coinflip/views/ConnectionStatusView';
import sound from '../utils/Sound';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';

/** Glow burst around the multiplier. `scale` = the controls' current screen scale. */
function multiplierSplash(scale: number): ParticlesData {
    const size = { from: 0.25 * scale, to: 0.6 * scale };
    return {
        id: 'glow_circle',
        type: 'image',
        speed: 3.5 * scale,
        numberOfParticles: 16,
        ignoreGravity: true,
        scale: { portrait: size, landscape: size },
        disappearSeconds: { min: 0.2, max: 0.5 },
    };
}

/** Seconds between the coin landing on a win and the win screen opening. */
const WIN_REVEAL_DELAY = 1.8;

/** Reward rays behind the coin on a win (frame 'rewardRays' of game_atlas). */
const RAYS = {
    /** Size relative to the coin's height. */
    sizeVsCoin: 2.4,
    /** Seconds per full turn. */
    secondsPerTurn: 8,
    inSeconds: 0.35,
    outSeconds: 0.3,
};

/** Glow burst around the coin on a win. `scale` = the coin's current screen scale. */
function coinWinSplash(scale: number): ParticlesData {
    const size = { from: 0.5 * scale, to: 1.2 * scale };
    return {
        id: 'glow_circle',
        type: 'image',
        speed: 6 * scale,
        numberOfParticles: 28,
        ignoreGravity: true,
        scale: { portrait: size, landscape: size },
        disappearSeconds: { min: 0.35, max: 0.8 },
    };
}

/**
 * Shown on a lost flip. Friendly, but none of them suggests the next flip is more likely to win
 * (this is a real-money game: no nudging to chase losses).
 */
const LOSS_MESSAGES = [
    'Not this time. Good luck!',
    'Better luck next time!',
    'So close! Good luck out there',
    'Not your flip this time',
    'Tough one! Good luck!',
    'The coin had other plans',
];

/** What each controller notice says to the player. Never implies a result the server didn't send. */
function noticeText(notice: Notice): string {
    switch (notice.kind) {
        case 'flip_failed': return 'Flip failed. Your bet was not taken.';
        case 'insufficient_balance': return 'Not enough balance for this bet';
        case 'invalid_bet': return 'That bet is not allowed';
        case 'quote_expired': return 'The multiplier was updated. Flip again to confirm.';
        case 'bet_not_placed': return 'Connection lost. Your bet was not placed.';
        case 'multiplier_updated': return `Multiplier updated to x${notice.multiplier.toFixed(2)}`;
        case 'session_reset': return 'Your previous session expired. Starting a new one.';
        default: return 'Something went wrong. Try again.';
    }
}

/**
 * Coin flip table: coin in the middle, controls (side | FLIP | bet) at the bottom in portrait or on
 * the right in landscape, balance bottom left.
 *
 * The scene draws; it decides nothing. Player input goes to the RoundController (the round
 * lifecycle, on top of the WebSocket session), and everything on screen comes back from it:
 * multiplier, result, payout and balance are only ever the server's.
 */
export default class MainScene extends BaseScene {
    private _background!: GradientBackground;
    /** The game itself (coin, controls, balance): what the camera shake moves. Overlays stay still. */
    private _world: Container = new Container();
    private _coinContainer!: ScaledContainer;
    private _coin!: CoinView;
    /** Reward rays behind the coin, only during a win. */
    private _rays!: Sprite;
    private _controls!: ControlsPanel;
    private _balance!: BalanceView;
    private _betPopup!: BetWheelPopup;
    /** Invisible full-screen layer under the controls: tapping it closes the side dropdown. */
    private _dismissLayer!: Graphics;
    private _objectsSender!: ObjectsSender;
    private _splashParticles!: SplashParticles;
    private _confetti!: ConfettiEmitter;
    private _winScreen!: WinScreen;
    private _toast!: MessageToast;
    private _connectionView!: ConnectionStatusView;

    private _controller: RoundController = coinFlipGame.controller;
    /** The round on screen (landing / win screen), so the same round is never presented twice. */
    private _presentingId: string | null = null;
    /** A won round waiting for CLAIM before it is settled with the server. */
    private _roundToSettle: Round | null = null;
    /** The next quote follows a bet the player just picked: celebrate it. */
    private _celebrateNextQuote: boolean = false;
    private _lastLossMessage: number = -1;
    /** While the coin is in the air the FLIP button is the TURBO button. */
    private _turboMode: boolean = false;

    private _side: CoinSide = this._controller.pick;
    private _bet: number = this._controller.bet;

    public init(): void {
        this._createBackground();
        this._createCoin();
        this._createDismissLayer();
        this._createControls();
        this._createBalance();
        this._createObjectsSender();
        this._createSplashParticles();
        this._createBetPopup();
        this._createToast();
        this._createWinScreen();
        this._createConfetti();
        // Win coins in front of everything, confetti included.
        this.addChild(this._winScreen.coinLayer);
        this._createConnectionView();

        const c = this._controller;
        c.on('state', this._onState);
        c.on('connection', this._onConnection);
        c.on('balance', this._onBalance);
        c.on('quote', this._onQuote);
        c.on('spin', this._onSpin);
        c.on('abort', this._onAbort);
        c.on('present', this._onPresent);
        c.on('notice', this._onNotice);
        // The welcome may have arrived during the loading screen: get the current picture.
        c.sync();
        if (c.quote === null) c.setBet(this._bet);
    }

    public onExit(): void {
        PlaneBasicAnimations.stopCameraShake(this._world);
        const c = this._controller;
        c.off('state', this._onState);
        c.off('connection', this._onConnection);
        c.off('balance', this._onBalance);
        c.off('quote', this._onQuote);
        c.off('spin', this._onSpin);
        c.off('abort', this._onAbort);
        c.off('present', this._onPresent);
        c.off('notice', this._onNotice);
    }

    public update(ticker: Ticker): void {
        this._coin.update(ticker.deltaMS);
        this._confetti.updateParticles(ticker.deltaMS);
        this._winScreen.update(ticker.deltaTime);
        this._betPopup.update(ticker.deltaMS);
        this._splashParticles.updateParticles(ticker.deltaTime);
    }

    // ---------------------------------------------------------------- creation

    private _createBackground(): void {
        this._background = new GradientBackground(BRAND_COLORS.mainBackground);
        this.addChild(this._background, this._world);
    }

    private _createCoin(): void {
        const container = new ScaledContainer();
        container.scaler.setSizes({
            portraitPosition: { x: 0.5, y: 0.35 }, portraitSize: { x: 0.75, y: 0.45 },
            landscapePosition: { x: 0.42, y: 0.5 }, landscapeSize: { x: 0.45, y: 0.65 },
        });
        this._coin = new CoinView();
        this._coin.showFace(this._side);
        const size = this._coin.designSize;
        container.scaler.setOriginalSize(size.width, size.height);
        // Reward rays first: they sit behind the coin and move / scale / shake with it.
        this._rays = new Sprite(Assets.get<Texture>('rewardRays'));
        this._rays.anchor.set(0.5);
        this._rays.eventMode = 'none';
        this._rays.visible = false;
        container.addChild(this._rays, this._coin);
        this._world.addChild(container);
        this._coinContainer = container;
    }

    private _createDismissLayer(): void {
        this._dismissLayer = new Graphics();
        this._dismissLayer.eventMode = 'static';
        this._dismissLayer.visible = false;
        this._dismissLayer.on('pointertap', () => this._controls.sideSelector.close());
        this._world.addChild(this._dismissLayer);
    }

    private _createControls(): void {
        const controls = new ControlsPanel(this._side, this._bet);
        this._world.addChild(controls);
        this._controls = controls;

        controls.sideSelector.onToggle = (open) => { this._dismissLayer.visible = open; };
        controls.sideSelector.onChange = (side) => this._onSideChanged(side);
        controls.betControl.onOpen = () => this._openBetPicker();
        controls.flipButton.onClick = () => this._onFlipButton();
        controls.setEnabled(false); // until the controller says a flip is possible
    }

    private _createBalance(): void {
        const balance = new BalanceView();
        balance.scaler.setSizes({
            portraitPosition: { x: 0.04, y: 0.975 }, portraitSize: { x: 0.9, y: 0.1 },
            landscapePosition: { x: 0.025, y: 0.96 }, landscapeSize: { x: 0.36, y: 0.15 },
        });
        this._world.addChild(balance);
        this._balance = balance;
        this._balance.setBalance(null); // "—" until the server reports one
    }

    private _createConnectionView(): void {
        // Topmost: when it blocks (replaced / failed), it blocks everything.
        this._connectionView = new ConnectionStatusView();
        this._connectionView.onAction = (status) => {
            if (status === 'replaced') this._controller.takeOver();
            else this._controller.retry();
        };
        this.addChild(this._connectionView);
    }

    private _createToast(): void {
        this._toast = new MessageToast();
        this.addChild(this._toast);
    }

    private _createWinScreen(): void {
        // Above everything except the confetti.
        this._winScreen = new WinScreen();
        this._winScreen.onClaim = () => this._onClaim();
        this._winScreen.onClosed = () => this._refreshControls(); // safety net: re-check once it is gone
        this.addChild(this._winScreen);
    }

    private _createConfetti(): void {
        // Topmost: it falls over the win screen too, and never takes taps.
        this._confetti = new ConfettiEmitter();
        this.addChild(this._confetti);
    }

    private _createBetPopup(): void {
        this._betPopup = new BetWheelPopup();
        this._betPopup.onConfirm = (bet) => this._onBetChanged(bet);
        this.addChild(this._betPopup);
    }

    private _createObjectsSender(): void {
        this._objectsSender = new ObjectsSender();
        this._world.addChild(this._objectsSender);
    }

    private _createSplashParticles(): void {
        this._splashParticles = new SplashParticles();
        this._world.addChild(this._splashParticles);
    }

    // ---------------------------------------------------------------- input

    private _onSideChanged(side: CoinSide): void {
        this._side = side;
        this._controller.setPick(side);
        if (this._coin.isSpinning || this._coin.side === side) return;
        this._coin.showFace(side);
        // Pop the coin in on its new face. Reset first, so quick changes don't compound the scale.
        gsap.killTweensOf(this._coin.scale);
        this._coin.scale.set(1);
        PlaneBasicAnimations.popObject(this._coin);
    }

    private _openBetPicker(): void {
        this._controls.sideSelector.close();
        this._betPopup.open(this._bet);
    }

    private _onBetChanged(bet: number): void {
        this._bet = bet;
        this._controls.betControl.setBet(bet);
        this._celebrateNextQuote = true;
        this._controller.setBet(bet); // the multiplier shows when the server quotes it
    }

    /** Glow splash on the multiplier + a wiggle (a new multiplier is on screen). */
    private _celebrateMultiplier(): void {
        const betControl = this._controls.betControl;
        betControl.wiggleMultiplier();
        // Splash particles live in screen space: convert the multiplier's position, and size the
        // particles by how much the controls are scaled on this screen.
        const position = this._splashParticles.toLocal(betControl.multiplierText.getGlobalPosition());
        const scale = this._controls.scale.x;
        this._splashParticles.showSplashParticles(multiplierSplash(scale), position);
    }

    // ---------------------------------------------------------------- controller events

    private _onState = (): void => {
        this._refreshControls();
    };

    private _onConnection = (status: ConnectionStatus): void => {
        this._connectionView.setStatus(status);
        this._refreshControls();
    };

    private _onBalance = (balance: number): void => {
        this._balance.setBalance(balance);
    };

    private _onQuote = (quote: Quote | null): void => {
        this._controls.betControl.setMultiplier(quote ? quote.multiplier : null);
        if (quote && this._celebrateNextQuote) {
            this._celebrateNextQuote = false;
            this._celebrateMultiplier();
        }
    };

    private _onSpin = (): void => {
        this._controls.sideSelector.close();
        this._startCoinSpin();
        this._setTurboMode(true); // shown, but usable only once the result is here
    };

    private _onAbort = (): void => {
        this._coin.abort(); // no round exists: back to the face it showed, no landing
        this._setTurboMode(false);
    };

    /** A random line from LOSS_MESSAGES, never the same one twice in a row. */
    private _nextLossMessage(): string {
        let index = Math.floor(Math.random() * LOSS_MESSAGES.length);
        if (LOSS_MESSAGES.length > 1 && index === this._lastLossMessage) index = (index + 1) % LOSS_MESSAGES.length;
        this._lastLossMessage = index;
        return LOSS_MESSAGES[index];
    }

    /** The coin takes off: open-ended spin (it only lands on a result the server sends) + flip sound. */
    private _startCoinSpin(): void {
        this._coin.spin();
        sound.playSound('flip_coin');
    }

    /** FLIP when idle, TURBO while the coin is in the air. */
    private _onFlipButton(): void {
        if (!this._turboMode) {
            this._controller.flip();
            return;
        }
        // Turbo only changes the timing: the coin still lands on the server's result.
        if (this._coin.turbo()) this._refreshControls();
    }

    private _setTurboMode(on: boolean): void {
        this._turboMode = on;
        this._controls.flipButton.text = on ? 'TURBO' : 'FLIP';
        this._refreshControls();
    }

    private _onPresent = (round: Round, info: PresentInfo): void => {
        this._presentRound(round, info);
    };

    private _onNotice = (notice: Notice): void => {
        this._toast.show(noticeText(notice));
        if (notice.kind === 'multiplier_updated') this._celebrateMultiplier();
    };

    // ---------------------------------------------------------------- round presentation

    private async _presentRound(round: Round, info: PresentInfo): Promise<void> {
        if (this._presentingId === round.id) return;
        this._presentingId = round.id;
        this._refreshControls();

        if (info.recovered) {
            // A round from before a drop / reload: show the side it was played on.
            this._side = round.pick;
            this._controls.sideSelector.side = round.pick;
            this._controller.setPick(round.pick);
        }
        if (info.quotedMultiplier !== null && info.quotedMultiplier !== round.multiplier) {
            this._toast.show(`Multiplier changed to x${round.multiplier.toFixed(2)}`);
        }

        if (!this._coin.isSpinning) this._startCoinSpin(); // a recovered round: the coin was resting
        const landed = this._coin.land(round.result);
        this._setTurboMode(true); // the result is known: TURBO can be used now
        await landed;
        if (this.destroyed) return;
        this._setTurboMode(false);

        sound.playSound('coin_land'); // the coin has stopped on the server's result
        if (round.payout > 0) {
            this._shakeCamera();
            // Confetti until CLAIM. The controls stay locked (_presentingId) until CLAIM.
            this._roundToSettle = round;
            this._confetti.start();
            // A moment on the table first: glow burst on the coin + a wiggle, then the win screen.
            // The coin's own win moment (glow, wiggle, rays + its sound), then the win screen.
            sound.playSound('coin_win');
            this._celebrateCoin();
            this._showRays();
            await this._wait(WIN_REVEAL_DELAY);
            if (this.destroyed) return;
            this._hideRays();
            // The win screen shows the server's payout and applied multiplier; the win sound with it.
            sound.playSound('win_coins');
            this._winScreen.show({ payout: round.payout, multiplier: round.multiplier });
            return; // settled on CLAIM
        }
        // Lost: a quick red wash over the screen (scene-level effects layer) + a friendly line.
        this.sceneManager.effects.redFade();
        this._toast.show(this._nextLossMessage());
        this._finishPresentation(round);
    }

    /** Glow burst from the coin's centre and a wiggle, sized to how big the coin is on screen. */
    private _celebrateCoin(): void {
        const position = this._splashParticles.toLocal(this._coin.getGlobalPosition());
        this._splashParticles.showSplashParticles(coinWinSplash(this._coinContainer.scale.x), position);
        gsap.killTweensOf(this._coin.scale);
        this._coin.scale.set(1);
        PlaneBasicAnimations.wiggleObject(this._coin, 0.18, 1.18);
    }

    /** Rays pop in behind the coin and keep turning until _hideRays. */
    private _showRays(): void {
        const rays = this._rays;
        const scale = (CoinView.COIN_HEIGHT * RAYS.sizeVsCoin) / rays.texture.orig.height;
        gsap.killTweensOf(rays);
        gsap.killTweensOf(rays.scale);
        rays.visible = true;
        rays.alpha = 0;
        rays.rotation = 0;
        rays.scale.set(0);
        gsap.to(rays, { alpha: 1, duration: RAYS.inSeconds });
        gsap.to(rays.scale, { x: scale, y: scale, duration: RAYS.inSeconds, ease: 'back.out' });
        gsap.to(rays, { rotation: Math.PI * 2, duration: RAYS.secondsPerTurn, ease: 'none', repeat: -1 });
    }

    /** Rays fade and shrink away (the win screen is opening). */
    private _hideRays(): void {
        const rays = this._rays;
        if (!rays.visible) return;
        gsap.killTweensOf(rays.scale);
        gsap.to(rays.scale, { x: 0, y: 0, duration: RAYS.outSeconds, ease: 'back.in' });
        gsap.to(rays, {
            alpha: 0,
            duration: RAYS.outSeconds,
            onComplete: () => {
                gsap.killTweensOf(rays); // stops the endless rotation too
                rays.visible = false;
            },
        });
    }

    /** Waits on the gsap clock, so it pauses with the game (hidden tab). */
    private _wait(seconds: number): Promise<void> {
        return new Promise(resolve => gsap.delayedCall(seconds, resolve));
    }

    /** Win jolt on the game layer, sized to the screen so it feels the same on any device. */
    private _shakeCamera(): void {
        const intensity = Math.min(this.app.screen.width, this.app.screen.height) * 0.01;
        PlaneBasicAnimations.cameraShake(this._world, intensity, 2);
    }

    private _onClaim(): void {
        this._confetti.stop(); // pieces already falling finish their fall
        const round = this._roundToSettle;
        this._roundToSettle = null;
        if (round) this._finishPresentation(round);
    }

    /** Hands the round back to the controller, which settles it with the server (ack). */
    private _finishPresentation(round: Round): void {
        this._presentingId = null;
        this._controller.presentationDone(round.id);
        this._refreshControls();
    }

    /**
     * Bet, side and FLIP work only when the controller allows a flip and no round is on screen.
     * While the coin is in the air the flip button is TURBO, usable once the result is known.
     */
    private _refreshControls(): void {
        const idle = this._controller.canFlip && !this._winScreen.isShowing && this._presentingId === null;
        this._controls.betControl.enabled = idle;
        this._controls.sideSelector.enabled = idle;
        this._controls.flipButton.enabled = this._turboMode ? this._coin.canTurbo : idle;
    }

    // ---------------------------------------------------------------- layout

    public resize(width: number, height: number): void {
        const landscape = width > height;
        this._background.resize(width, height);
        this._dismissLayer.clear().rect(0, 0, width, height).fill({ color: 0x000000, alpha: 0.001 });

        this._controls.setLayout(landscape ? 'column' : 'row');
        this._controls.scaler.resize(width, height);
        this._coinContainer.scaler.resize(width, height);
        this._balance.scaler.resize(width, height);
        this._betPopup.resize(width, height);
        this._objectsSender.resize(width, height);
        this._confetti.resize(width, height);
        this._winScreen.resize(width, height);
        this._connectionView.resize(width, height);
        this._toast.scaler.resize(width, height);
    }
}
