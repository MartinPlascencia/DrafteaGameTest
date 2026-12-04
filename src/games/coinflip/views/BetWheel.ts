import { Container, FederatedPointerEvent, FederatedWheelEvent, Graphics, Rectangle, Text } from 'pixi.js';
import { COLORS, textStyle } from './theme';

/**
 * Vertical number wheel (like a phone's date picker): drag or scroll the mouse wheel to spin it,
 * flick for inertia, tap a row to jump to it. It always settles on a whole value, the one in the
 * centre band.
 *
 * Only VISIBLE_ROWS + 2 Text objects exist, recycled as it spins, so the range can be any size.
 * Call update(deltaMS) every frame (the scene's update), so it stops when the game is paused.
 */
export default class BetWheel extends Container {
    public onChange?: (value: number) => void;

    private static readonly VISIBLE_ROWS = 5;
    /** Inertia decay per ms (velocity *= FRICTION^dt). */
    private static readonly FRICTION = 0.994;
    private static readonly TAP_THRESHOLD = 8;

    private _min: number;
    private _max: number;
    private _rowHeight: number;
    private _width: number;
    private _rows: Text[] = [];

    /** Position in rows: 0 = min. Fractional while moving. */
    private _pos: number = 0;
    /** Rows per ms. */
    private _velocity: number = 0;
    private _snapTarget: number | null = null;
    private _dragging: boolean = false;
    private _dragStartY: number = 0;
    private _dragMoved: number = 0;
    private _lastY: number = 0;
    private _lastTime: number = 0;
    private _lastValue: number;

    constructor(min: number, max: number, width: number = 440, rowHeight: number = 84) {
        super();
        this._min = min;
        this._max = max;
        this._width = width;
        this._rowHeight = rowHeight;
        this._lastValue = min;

        const visibleHeight = BetWheel.VISIBLE_ROWS * rowHeight;
        const top = -visibleHeight / 2;

        const band = new Graphics()
            .roundRect(-width / 2, -rowHeight / 2, width, rowHeight, 22)
            .fill({ color: COLORS.selected, alpha: 0.9 })
            .stroke({ color: COLORS.buttonStroke, width: 3, alignment: 1 });
        this.addChild(band);

        const rows = new Container();
        for (let i = 0; i < BetWheel.VISIBLE_ROWS + 2; i++) {
            const row = new Text({ text: '', style: textStyle(54) });
            row.anchor.set(0.5);
            rows.addChild(row);
            this._rows.push(row);
        }
        const mask = new Graphics().rect(-width / 2, top, width, visibleHeight).fill(0xffffff);
        rows.mask = mask;
        this.addChild(rows, mask);

        this.eventMode = 'static';
        this.cursor = 'grab';
        this.hitArea = new Rectangle(-width / 2, top, width, visibleHeight);
        this.on('pointerdown', this._onDown, this);
        this.on('globalpointermove', this._onMove, this);
        this.on('pointerup', this._onUp, this);
        this.on('pointerupoutside', this._onUp, this);
        this.on('wheel', this._onWheel, this);

        this._render();
    }

    public get value(): number {
        return this._min + Math.round(this._pos);
    }

    /** Jumps to a value with no animation. */
    public setValue(value: number): void {
        this._pos = this._clampPos(value - this._min);
        this._velocity = 0;
        this._snapTarget = null;
        this._lastValue = this.value;
        this._render();
    }

    /** Spins (animated) to a value, clamped to the range. */
    public scrollTo(value: number): void {
        this._velocity = 0;
        this._snapTarget = this._clampPos(Math.round(value) - this._min);
    }

    /**
     * Spins by `delta` from where it is heading (so tapping +50 twice quickly adds 100).
     * Stops at the ends of the range.
     */
    public step(delta: number): void {
        const from = this._snapTarget ?? Math.round(this._pos);
        this.scrollTo(this._min + from + delta);
    }

    public get designSize(): { width: number, height: number } {
        return { width: this._width, height: BetWheel.VISIBLE_ROWS * this._rowHeight };
    }

    public update(deltaMS: number): void {
        if (!this._dragging) {
            if (this._snapTarget === null && Math.abs(this._velocity) > 0.002) {
                this._pos += this._velocity * deltaMS;
                this._velocity *= Math.pow(BetWheel.FRICTION, deltaMS);
                const clamped = this._clampPos(this._pos);
                if (clamped !== this._pos) {
                    this._pos = clamped;
                    this._velocity = 0;
                }
            } else {
                this._velocity = 0;
                const target = this._snapTarget ?? Math.round(this._pos);
                this._pos += (target - this._pos) * Math.min(1, deltaMS / 70);
                if (Math.abs(target - this._pos) < 0.002) {
                    this._pos = target;
                    this._snapTarget = null;
                }
            }
        }
        this._render();
    }

    // ---------------------------------------------------------------- input

    private _onDown(event: FederatedPointerEvent): void {
        const y = event.getLocalPosition(this).y;
        this._dragging = true;
        this._dragStartY = y;
        this._lastY = y;
        this._lastTime = performance.now();
        this._dragMoved = 0;
        this._velocity = 0;
        this._snapTarget = null;
        this.cursor = 'grabbing';
    }

    private _onMove(event: FederatedPointerEvent): void {
        if (!this._dragging) return;
        const y = event.getLocalPosition(this).y;
        const now = performance.now();
        const dy = y - this._lastY;
        const dt = Math.max(1, now - this._lastTime);
        this._pos = this._clampPos(this._pos - dy / this._rowHeight);
        // Smoothed so a final slow frame doesn't kill a flick.
        this._velocity = this._velocity * 0.4 + (-dy / this._rowHeight / dt) * 0.6;
        this._dragMoved = Math.max(this._dragMoved, Math.abs(y - this._dragStartY));
        this._lastY = y;
        this._lastTime = now;
    }

    private _onUp(event: FederatedPointerEvent): void {
        if (!this._dragging) return;
        this._dragging = false;
        this.cursor = 'grab';
        if (this._dragMoved < BetWheel.TAP_THRESHOLD) {
            // Tap: go to the tapped row.
            const rowOffset = Math.round(event.getLocalPosition(this).y / this._rowHeight);
            this._velocity = 0;
            this._snapTarget = this._clampPos(Math.round(this._pos) + rowOffset);
        } else if (performance.now() - this._lastTime > 80) {
            this._velocity = 0; // held still before letting go: no flick
        }
    }

    private _onWheel(event: FederatedWheelEvent): void {
        event.preventDefault?.();
        const steps = Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / 100));
        const from = this._snapTarget ?? Math.round(this._pos);
        this._velocity = 0;
        this._snapTarget = this._clampPos(from + steps);
    }

    // ---------------------------------------------------------------- drawing

    private _render(): void {
        const base = Math.floor(this._pos);
        const fraction = this._pos - base;
        const half = Math.floor(this._rows.length / 2);
        const selected = Math.round(this._pos);

        this._rows.forEach((row, i) => {
            const index = base + i - half;
            const value = this._min + index;
            if (value < this._min || value > this._max) {
                row.visible = false;
                return;
            }
            const y = (i - half - fraction) * this._rowHeight;
            const distance = Math.abs(y) / this._rowHeight;
            row.visible = true;
            row.y = y;
            row.text = String(value);
            row.alpha = Math.max(0.15, 1 - distance * 0.32);
            row.scale.set(1 - Math.min(distance, 3) * 0.12);
            row.style.fill = index === selected ? COLORS.text : COLORS.textMuted;
        });

        if (this.value !== this._lastValue) {
            this._lastValue = this.value;
            this.onChange?.(this.value);
        }
    }

    private _clampPos(pos: number): number {
        return Math.min(Math.max(pos, 0), this._max - this._min);
    }
}
