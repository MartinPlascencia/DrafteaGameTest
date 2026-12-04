import { Graphics, Ticker } from 'pixi.js';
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
import { BET_LIMITS } from '../games/coinflip/views/theme';
import { CoinSide, Quote, Round } from '../types/coinflip';
import { ParticlesData } from '../types/game';
import { CoinFlipBackend, BalanceSource } from '../games/coinflip/CoinFlipApi';
import DemoCoinFlipBackend from '../games/coinflip/DemoServer';
import { RequestError } from '../core/GameSession';
import WinScreen from '../games/coinflip/views/WinScreen';
import MessageToast from '../games/coinflip/views/MessageToast';
import sound from '../utils/Sound';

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

/**
 * Coin flip table: coin in the middle, controls (side | FLIP | bet) at the bottom in portrait or on
 * the right in landscape, balance bottom left.
 *
 * Every number it shows (multiplier, result, payout, balance) comes from the backend
 * (CoinFlipBackend). For now that is DemoCoinFlipBackend; the WebSocket CoinFlipApi implements
 * the same interface, so connecting the server replaces one line (see _backend).
 * The bet and the side are the player's choices and stay local.
 */
export default class MainScene extends BaseScene {
    private _background!: GradientBackground;
    private _coinContainer!: ScaledContainer;
    private _coin!: CoinView;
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

    // TEMPORARY backend: replace with the WebSocket CoinFlipApi when the server is connected.
    private _backend: CoinFlipBackend = new DemoCoinFlipBackend();
    /** Latest quote for the current bet (null while it is being requested). */
    private _quote: Quote | null = null;
    /** A won round waiting for CLAIM before it is acked (the payout is credited on ack). */
    private _roundToSettle: Round | null = null;

    private _side: CoinSide = 'heads';
    private _bet: number = BET_LIMITS.default;
    private _flipping: boolean = false;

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

        this._backend.on('balance', this._onBalance);
        this._backend.on('quoteChanged', this._onQuoteChanged);
        this._loadBalance();
        this._requestQuote(this._bet, false);
    }

    public onExit(): void {
        this._backend.off('balance', this._onBalance);
        this._backend.off('quoteChanged', this._onQuoteChanged);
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
        this.addChild(this._background);
    }

    private _createCoin(): void {
        const container = new ScaledContainer();
        container.scaler.setSizes({
            portraitPosition: { x: 0.5, y: 0.4 }, portraitSize: { x: 0.65, y: 0.38 },
            landscapePosition: { x: 0.45, y: 0.5 }, landscapeSize: { x: 0.35, y: 0.55 },
        });
        this._coin = new CoinView();
        this._coin.showFace(this._side);
        const size = this._coin.designSize;
        container.scaler.setOriginalSize(size.width, size.height);
        container.addChild(this._coin);
        this.addChild(container);
        this._coinContainer = container;
    }

    private _createDismissLayer(): void {
        this._dismissLayer = new Graphics();
        this._dismissLayer.eventMode = 'static';
        this._dismissLayer.visible = false;
        this._dismissLayer.on('pointertap', () => this._controls.sideSelector.close());
        this.addChild(this._dismissLayer);
    }

    private _createControls(): void {
        const controls = new ControlsPanel(this._side, this._bet);
        this.addChild(controls);
        this._controls = controls;

        controls.sideSelector.onToggle = (open) => { this._dismissLayer.visible = open; };
        controls.sideSelector.onChange = (side) => this._onSideChanged(side);
        controls.betControl.onOpen = () => this._openBetPicker();
        controls.flipButton.onClick = () => this._onFlip();
    }

    private _createBalance(): void {
        const balance = new BalanceView();
        balance.scaler.setSizes({
            portraitPosition: { x: 0.04, y: 0.975 }, portraitSize: { x: 0.9, y: 0.1 },
            landscapePosition: { x: 0.025, y: 0.96 }, landscapeSize: { x: 0.36, y: 0.15 },
        });
        this.addChild(balance);
        this._balance = balance;
        this._balance.setBalance(null); // "—" until the backend reports one
    }

    private _createToast(): void {
        this._toast = new MessageToast();
        this.addChild(this._toast);
    }

    private _createWinScreen(): void {
        // Above everything except the confetti.
        this._winScreen = new WinScreen();
        this._winScreen.onClaim = () => this._onClaim();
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
        this.addChild(this._objectsSender);
    }

    private _createSplashParticles(): void {
        this._splashParticles = new SplashParticles();
        this.addChild(this._splashParticles);
    }

    // ---------------------------------------------------------------- input

    private _onSideChanged(side: CoinSide): void {
        this._side = side;
        this._coin.showFace(side);
    }

    private _openBetPicker(): void {
        this._controls.sideSelector.close();
        this._betPopup.open(this._bet);
    }

    private _onBetChanged(bet: number): void {
        this._bet = bet;
        this._controls.betControl.setBet(bet);
        this._requestQuote(bet, true);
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

    // ---------------------------------------------------------------- backend data

    /** Every balance shown comes from here: the backend's replies and pushes. */
    private _onBalance = (balance: number, _source: BalanceSource): void => {
        this._balance.setBalance(balance);
    };

    private async _loadBalance(): Promise<void> {
        try {
            await this._backend.getBalance(); // shown through _onBalance
        } catch (error) {
            this._showError(error);
        }
    }

    /** Asks for the multiplier of a bet. Shows "x—" until it arrives; ignores late answers for an old bet. */
    private async _requestQuote(bet: number, celebrate: boolean): Promise<void> {
        this._quote = null;
        this._controls.betControl.setMultiplier(null);
        try {
            const quote = await this._backend.getQuote(bet);
            if (this.destroyed || bet !== this._bet) return;
            this._quote = quote;
            this._controls.betControl.setMultiplier(quote.multiplier);
            if (celebrate) this._celebrateMultiplier();
        } catch (error) {
            if (!this.destroyed && bet === this._bet) this._showError(error);
        }
    }

    /** The server moved the tiers while the player idles: show the new multiplier and say so. */
    private _onQuoteChanged = (quote: Quote): void => {
        if (!this._quote || quote.quoteId !== this._quote.quoteId) return;
        this._quote = { ...this._quote, multiplier: quote.multiplier };
        this._controls.betControl.setMultiplier(quote.multiplier);
        this._celebrateMultiplier();
        this._toast.show(`Multiplier updated to x${quote.multiplier.toFixed(2)}`);
    };

    // ---------------------------------------------------------------- round

    private async _onFlip(): Promise<void> {
        if (this._flipping) return;
        this._flipping = true;
        this._controls.sideSelector.close();
        this._controls.setEnabled(false);

        const pick = this._side;
        const bet = this._bet;
        this._coin.spin(); // open-ended: it only lands on a result the backend sends

        let quote: Quote;
        let round: Round;
        try {
            quote = this._quote && this._quote.bet === bet && this._quote.expiresAt > Date.now() + 1000
                ? this._quote
                : await this._backend.getQuote(bet);
            round = await this._backend.placeRound(bet, pick, quote.quoteId);
        } catch (error) {
            this._coin.abort();
            this._showError(error);
            if (error instanceof RequestError && error.code === 'QUOTE_EXPIRED') this._requestQuote(bet, false);
            this._endRound();
            return;
        }
        if (this.destroyed) return;

        // The backend says which multiplier it applied; if the tiers moved since the quote, tell the player.
        if (round.multiplier !== quote.multiplier) {
            this._toast.show(`Multiplier changed to x${round.multiplier.toFixed(2)}`);
            this._controls.betControl.setMultiplier(round.multiplier);
        }

        await this._coin.land(round.result);
        if (this.destroyed) return;

        sound.playSound('reel_finished');
        if (round.payout > 0) {
            sound.playSound('win_coins');
            // Confetti until CLAIM; the win screen shows the backend's payout and applied multiplier.
            this._roundToSettle = round;
            this._confetti.start();
            this._winScreen.show({ payout: round.payout, multiplier: round.multiplier });
            return; // settled (and the controls unlocked) on CLAIM
        }
        await this._settle(round);
    }

    private _onClaim(): void {
        this._confetti.stop(); // pieces already falling finish their fall
        const round = this._roundToSettle;
        this._roundToSettle = null;
        if (round) this._settle(round);
        else this._endRound();
    }

    /** Acks the round: the backend credits the payout and reports the new balance (_onBalance). */
    private async _settle(round: Round): Promise<void> {
        try {
            await this._backend.ackRound(round.id);
        } catch (error) {
            // With the server, the RoundController will retry / resume from welcome.openRound.
            this._showError(error);
        }
        if (!this.destroyed) this._endRound();
    }

    private _endRound(): void {
        this._flipping = false;
        this._controls.setEnabled(true);
    }

    /** A short, honest message. Never implies a result the backend didn't send. */
    private _showError(error: unknown): void {
        console.warn('[MainScene]', error);
        if (!(error instanceof RequestError)) {
            this._toast.show('Something went wrong. Try again.');
            return;
        }
        if (error.outcomeUnknown) {
            this._toast.show('Connection problem. Checking your round...');
            return;
        }
        const messages: Record<string, string> = {
            INSUFFICIENT_BALANCE: 'Not enough balance for this bet',
            INTERNAL: 'Flip failed. Your bet was not taken.',
            QUOTE_EXPIRED: 'The multiplier expired. Try again.',
            ROUND_OPEN: 'A round is still open',
            INVALID_BET: 'That bet is not allowed',
            NOT_CONNECTED: 'Not connected. Try again in a moment.',
        };
        this._toast.show(messages[error.code] ?? 'Something went wrong. Try again.');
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
        this._toast.scaler.resize(width, height);
    }
}
