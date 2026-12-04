import { Particle, ParticleContainer, Texture } from 'pixi.js';

export interface ConfettiOptions {
    /** Colors picked at random per piece. */
    colors?: number[];
    /** Pieces spawned per second while emitting, at a 1000px-wide screen (scales with width). */
    rate?: number;
    /** Hard cap of pieces alive at once. */
    maxParticles?: number;
    /** Piece size as a fraction of the screen's shorter side. */
    size?: number;
}

type Piece = {
    particle: Particle,
    alive: boolean,
    vx: number,          // px / s
    vy: number,          // px / s
    spin: number,        // rad / s
    width: number,       // px
    height: number,      // px
    flipPhase: number,   // rad: fakes the piece tumbling in 3D (scaleY follows cos)
    flipSpeed: number,   // rad / s
    swayPhase: number,
    swaySpeed: number,   // rad / s
    swayAmount: number,  // px / s of side drift
};

const DEFAULTS: Required<ConfettiOptions> = {
    colors: [0xa12cff, 0x7a22e6, 0xffd34d, 0xffffff, 0xff5fd2, 0x4de1ff],
    rate: 90,
    maxParticles: 350,
    size: 0.016,
};

/** Physics, in screen pixels and seconds (scaled by screen height so it feels the same everywhere). */
const PHYSICS = {
    gravity: 0.55,        // screen heights / s²
    terminalSpeed: 0.32,  // screen heights / s: paper falls slowly
    airDrag: 1.6,         // horizontal damping per second
};

/**
 * Confetti: small colored rectangles that fall with gravity, air drag, side sway and a tumbling
 * flip. Screen-space (add it to the scene unscaled and call resize).
 *
 *   confetti.start(2500);   // emit for 2.5 s, then stop emitting
 *   confetti.enabled = false; // stop emitting now
 *
 * Turning it off only stops NEW pieces: the ones already falling keep going until they leave the
 * bottom of the screen. Pieces are recycled, and it draws through a ParticleContainer (one batch),
 * so hundreds of pieces stay cheap on low-end phones. Call updateParticles(deltaMS) every frame.
 */
export default class ConfettiEmitter extends ParticleContainer {
    private _options: Required<ConfettiOptions>;
    private _pieces: Piece[] = [];
    private _free: Piece[] = [];
    private _enabled: boolean = false;
    /** Remaining emit time in ms when started with a duration, null = until turned off. */
    private _emitTimeLeft: number | null = null;
    private _spawnBudget: number = 0;
    private _screen = { width: 0, height: 0 };

    constructor(options: ConfettiOptions = {}) {
        super({
            texture: Texture.WHITE,
            dynamicProperties: { position: true, rotation: true, vertex: true, color: true },
        });
        this._options = { ...DEFAULTS, ...options };
        this.eventMode = 'none'; // never blocks taps on the UI below
    }

    /** Emitting new pieces or not. Turning it off lets the falling pieces finish. */
    public get enabled(): boolean {
        return this._enabled;
    }

    public set enabled(value: boolean) {
        this._enabled = value;
        if (!value) this._emitTimeLeft = null;
    }

    /** Starts emitting, for durationMs if given (then it turns itself off), otherwise until turned off. */
    public start(durationMs?: number): void {
        this._enabled = true;
        this._emitTimeLeft = durationMs ?? null;
    }

    public stop(): void {
        this.enabled = false;
    }

    /** Pieces still on screen (falling ones included after turning off). */
    public get activeCount(): number {
        return this._pieces.length - this._free.length;
    }

    public resize(width: number, height: number): void {
        this._screen.width = width;
        this._screen.height = height;
    }

    public updateParticles(deltaMS: number): void {
        const dt = Math.min(deltaMS, 50) / 1000; // clamp: a long frame doesn't teleport pieces
        const { width, height } = this._screen;
        if (width === 0 || height === 0) return;

        if (this._enabled) {
            this._spawnBudget += this._options.rate * (width / 1000) * dt;
            while (this._spawnBudget >= 1) {
                this._spawnBudget -= 1;
                this._spawn();
            }
            if (this._emitTimeLeft !== null) {
                this._emitTimeLeft -= deltaMS;
                if (this._emitTimeLeft <= 0) this.enabled = false;
            }
        } else {
            this._spawnBudget = 0;
        }

        const gravity = PHYSICS.gravity * height;
        const terminal = PHYSICS.terminalSpeed * height;
        const drag = Math.max(0, 1 - PHYSICS.airDrag * dt);
        const bottom = height + this._maxPieceSize();

        for (const piece of this._pieces) {
            if (!piece.alive) continue;
            const p = piece.particle;

            piece.vy = Math.min(piece.vy + gravity * dt, terminal);
            piece.vx *= drag;
            piece.swayPhase += piece.swaySpeed * dt;
            piece.flipPhase += piece.flipSpeed * dt;

            p.x += (piece.vx + Math.sin(piece.swayPhase) * piece.swayAmount) * dt;
            p.y += piece.vy * dt;
            p.rotation += piece.spin * dt;
            p.scaleX = piece.width / Texture.WHITE.orig.width;
            p.scaleY = (piece.height / Texture.WHITE.orig.height) * Math.cos(piece.flipPhase);

            if (p.y > bottom) this._kill(piece);
        }
    }

    // ---------------------------------------------------------------- pool

    private _spawn(): void {
        if (this.activeCount >= this._options.maxParticles) return;
        const piece = this._free.pop() ?? this._create();
        const { width, height } = this._screen;
        const size = this._options.size * Math.min(width, height);
        const colors = this._options.colors;

        piece.alive = true;
        piece.width = size * (0.6 + Math.random() * 0.6);
        piece.height = size * (1.1 + Math.random() * 0.9);
        piece.vx = (Math.random() - 0.5) * 0.25 * width;
        piece.vy = (0.05 + Math.random() * 0.15) * height;
        piece.spin = (Math.random() - 0.5) * 8;
        piece.flipPhase = Math.random() * Math.PI * 2;
        piece.flipSpeed = 4 + Math.random() * 8;
        piece.swayPhase = Math.random() * Math.PI * 2;
        piece.swaySpeed = 1.5 + Math.random() * 2.5;
        piece.swayAmount = (0.02 + Math.random() * 0.05) * width;

        const p = piece.particle;
        p.x = Math.random() * width;
        p.y = -Math.random() * height * 0.15 - size * 2; // start just above the top edge, staggered
        p.rotation = Math.random() * Math.PI * 2;
        p.tint = colors[Math.floor(Math.random() * colors.length)];
        p.alpha = 1;
    }

    private _create(): Piece {
        const particle = new Particle({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5, alpha: 0 });
        this.addParticle(particle);
        const piece: Piece = {
            particle, alive: false, vx: 0, vy: 0, spin: 0, width: 0, height: 0,
            flipPhase: 0, flipSpeed: 0, swayPhase: 0, swaySpeed: 0, swayAmount: 0,
        };
        this._pieces.push(piece);
        return piece;
    }

    /** Hidden and back to the pool (kept in the container: removing from a ParticleContainer is O(n)). */
    private _kill(piece: Piece): void {
        piece.alive = false;
        piece.particle.alpha = 0;
        this._free.push(piece);
    }

    private _maxPieceSize(): number {
        return this._options.size * Math.min(this._screen.width, this._screen.height) * 2;
    }
}
