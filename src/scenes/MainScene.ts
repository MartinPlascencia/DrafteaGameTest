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
import { TEXTS, EFFECTS, LAYOUT, fillText, splashData } from '../data/coinflip/config';
import coinFlipGame from '../games/coinflip/CoinFlipGame';
import RoundController, { ConnectionStatus, Notice, PresentInfo } from '../games/coinflip/RoundController';
import WinScreen from '../games/coinflip/views/WinScreen';
import MessageToast from '../games/coinflip/views/MessageToast';
import ConnectionStatusView from '../games/coinflip/views/ConnectionStatusView';
import sound from '../utils/Sound';
import PlaneBasicAnimations from '../utils/PlaneBasicAnimations';

/** What each controller notice says to the player (texts.json). Never implies a result the server didn't send. */
function noticeText(notice: Notice): string {
    const notices: Record<string, string> = TEXTS.notices;
    const template = notices[notice.kind] ?? TEXTS.notices.error;
    return fillText(template, notice.kind === 'multiplier_updated' ? { multiplier: notice.multiplier.toFixed(2) } : {});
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
    /** Resolves once the flip animation (background bundle) has loaded. FLIP waits for it. */
    private _coinAnimationReady: Promise<void> = Promise.resolve();
    /** The flip animation gave up loading: stop showing "Loading..." (the player was told). */
    private _coinAnimationFailed: boolean = false;
    /** While the coin is in the air the FLIP button is the TURBO button. */
    private _turboMode: boolean = false;

    /** null until the player picks a side: the first flip needs a choice (FLIP is off until then). */
    private _side: CoinSide | null = null;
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
        // The flip animation loads after START (background): FLIP stays off until it is here.
        this._coinAnimationReady = this._loadCoinAnimation();

        // The welcome may have arrived during the loading screen: get the current picture.
        // (Before the hint below: a recovered round sets the side, so it needs no hint.)
        c.sync();

        // First flip: the player picks a side first (also gives the flip animation time to load).
        if (this._side === null && this._presentingId === null) {
            PlaneBasicAnimations.pulse(this._controls.sideSelector, 1.06, 0.6);
            this._toast.show(TEXTS.chooseSide, 3.5);
        }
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
        container.scaler.setSizes(LAYOUT.coin);
        this._coin = new CoinView();
        this._coin.showFace(this._side ?? 'heads'); // resting on heads until the player picks
        const size = this._coin.designSize;
        container.scaler.setOriginalSize(size.width, size.height);
        // Reward rays first: they sit behind the coin and move / scale / shake with it.
        // Texture set on the first win (_showRays): the rays load in the background after START.
        this._rays = new Sprite(Texture.EMPTY);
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

        controls.sideSelector.onToggle = (open) => {
            this._dismissLayer.visible = open;
            if (open) {
                PlaneBasicAnimations.stopPulse(controls.sideSelector); // found it: stop the hint pulse
                this._toast.hide(); // the open list sits where the toast is
            }
        };
        controls.sideSelector.onChange = (side) => this._onSideChanged(side);
        controls.betControl.onOpen = () => this._openBetPicker();
        controls.flipButton.onClick = () => this._onFlipButton();
        controls.setEnabled(false); // until the controller says a flip is possible
    }

    private _createBalance(): void {
        const balance = new BalanceView();
        balance.scaler.setSizes(LAYOUT.balance);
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
        this._winScreen.onClosed = () => {
            this._refreshControls(); // safety net: re-check once it is gone
            this._sendCoinsToBalance();
        };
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
        const first = this._side === null;
        this._side = side;
        this._controller.setPick(side);
        if (first) {
            PlaneBasicAnimations.stopPulse(this._controls.sideSelector);
            this._refreshControls();
        }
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
        this._splashParticles.showSplashParticles(splashData(EFFECTS.splashes.multiplier, scale), position);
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

    /** After CLAIM: a few coins fly from the coin to the wallet (the balance rolls up as the ack lands). */
    private _sendCoinsToBalance(): void {
        const coins = EFFECTS.win.coinsToBalance;
        this._objectsSender.sendObjects(coins.texture, this._coin, this._balance.coinTarget, coins.count, coins.secondsBetween);
        // The first coin leaves right away, so it lands after one flight: wiggle the balance then.
        gsap.delayedCall(ObjectsSender.FLY_SECONDS, () => {
            if (this.destroyed) return;
            this._balance.wiggle();
            sound.playSound('cash');
        });
    }

    /** Removes the "choose your side" hint (pulse + message), if it is still up. */
    private _clearChooseSideHint(): void {
        PlaneBasicAnimations.stopPulse(this._controls.sideSelector);
        if (this._toast.message === TEXTS.chooseSide) this._toast.hide();
    }

    /**
     * The flip animation loads after START (background bundle). Retries a couple of times; if it
     * still fails, says so (FLIP can't work without it). Resolves either way, so a recovered round
     * never waits forever (without the animation the coin just shows the result face).
     */
    private async _loadCoinAnimation(): Promise<void> {
        const retryDelays = [1, 2]; // seconds before each retry
        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
            try {
                await Assets.load('coin_animation');
                if (this.destroyed) return;
                this._coin.setAnimationReady();
                this._refreshControls();
                return;
            } catch (error) {
                console.warn(`[MainScene] Coin animation failed to load (attempt ${attempt + 1}):`, error);
                if (attempt < retryDelays.length) await this._wait(retryDelays[attempt]);
                if (this.destroyed) return;
            }
        }
        this._coinAnimationFailed = true;
        this._connectionView.setLoading(false);
        this._toast.show(TEXTS.notices.load_failed, 6);
    }

    /** A random loss line (texts.json), never the same one twice in a row. */
    private _nextLossMessage(): string {
        let index = Math.floor(Math.random() * TEXTS.lossMessages.length);
        if (TEXTS.lossMessages.length > 1 && index === this._lastLossMessage) index = (index + 1) % TEXTS.lossMessages.length;
        this._lastLossMessage = index;
        return TEXTS.lossMessages[index];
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
        this._controls.flipButton.text = on ? TEXTS.turbo : TEXTS.flip;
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
            // A round from before a drop / reload: show the side it was played on (right away, so a
            // "choose your side" hint goes before waiting for anything).
            this._side = round.pick;
            this._controls.sideSelector.side = round.pick;
            this._clearChooseSideHint(); // the round already has a side
            this._controller.setPick(round.pick);
        }

        // A round recovered right at startup can arrive before the flip animation: wait for it.
        await this._coinAnimationReady;
        if (this.destroyed) return;
        if (info.quotedMultiplier !== null && info.quotedMultiplier !== round.multiplier) {
            this._toast.show(fillText(TEXTS.multiplierChanged, { multiplier: round.multiplier.toFixed(2) }));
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
            await this._wait(EFFECTS.win.revealDelay);
            if (this.destroyed) return;
            this._hideRays();
            // The win screen shows the server's payout and applied multiplier; the win sound with it.
            sound.playSound('win_coins');
            sound.playSound('win_sound');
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
        this._splashParticles.showSplashParticles(splashData(EFFECTS.splashes.coinWin, this._coinContainer.scale.x), position);
        gsap.killTweensOf(this._coin.scale);
        this._coin.scale.set(1);
        PlaneBasicAnimations.wiggleObject(this._coin, EFFECTS.win.coinWiggle.seconds, EFFECTS.win.coinWiggle.scale);
    }

    /** Rays pop in behind the coin and keep turning until _hideRays. */
    private _showRays(): void {
        const rays = this._rays;
        if (rays.texture === Texture.EMPTY) {
            // Background bundle (game-extras). On a very slow connection it may not be here yet: no rays.
            if (!Assets.cache.has('rewardRays')) return;
            rays.texture = Assets.get<Texture>('rewardRays');
        }
        const scale = (CoinView.COIN_HEIGHT * EFFECTS.rays.sizeVsCoin) / rays.texture.orig.height;
        gsap.killTweensOf(rays);
        gsap.killTweensOf(rays.scale);
        rays.visible = true;
        rays.alpha = 0;
        rays.rotation = 0;
        rays.scale.set(0);
        gsap.to(rays, { alpha: 1, duration: EFFECTS.rays.inSeconds });
        gsap.to(rays.scale, { x: scale, y: scale, duration: EFFECTS.rays.inSeconds, ease: 'back.out' });
        gsap.to(rays, { rotation: Math.PI * 2, duration: EFFECTS.rays.secondsPerTurn, ease: 'none', repeat: -1 });
    }

    /** Rays fade and shrink away (the win screen is opening). */
    private _hideRays(): void {
        const rays = this._rays;
        if (!rays.visible) return;
        gsap.killTweensOf(rays.scale);
        gsap.to(rays.scale, { x: 0, y: 0, duration: EFFECTS.rays.outSeconds, ease: 'back.in' });
        gsap.to(rays, {
            alpha: 0,
            duration: EFFECTS.rays.outSeconds,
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
        const shake = EFFECTS.win.cameraShake;
        const intensity = Math.min(this.app.screen.width, this.app.screen.height) * shake.intensity;
        PlaneBasicAnimations.cameraShake(this._world, intensity, shake.seconds);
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
        this._controls.flipButton.enabled = this._turboMode
            ? this._coin.canTurbo
            : idle && this._side !== null && this._coin.isAnimationReady;
        // Ready to flip but the animation isn't here yet: say so (spinning-arrow banner) until it is.
        this._connectionView.setLoading(
            idle && this._side !== null && !this._coin.isAnimationReady && !this._coinAnimationFailed,
        );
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
