import { Container } from "pixi.js";

/**
 * Object pool. Items are tracked explicitly (not by alpha), so fading an item out
 * does NOT return it to the pool: call release() when you're done with it.
 *
 * Items handed out by get() also carry returnToPool(), so code that only has the
 * item (not the pool) can give it back: item.returnToPool().
 */
export type Pooled<T> = T & { returnToPool(): void };

export default class Pool<T extends Container> {
    private _all: T[] = [];
    private _free: T[] = [];
    private _active: Set<T> = new Set();
    private _factory!: () => T;

    public setFactory(factory: () => T): void {
        this._factory = factory;
    }

    public get(): Pooled<T> {
        let item = this._free.pop() as Pooled<T> | undefined;

        if (!item) {
            const created = this._factory() as Pooled<T>;
            created.returnToPool = () => this.release(created);
            this._all.push(created);
            item = created;
        }

        item.alpha = 1;
        item.visible = true;
        this._active.add(item);

        return item;
    }

    public release(item: T): void {
        if (!this._active.delete(item)) return;
        item.visible = false;
        this._free.push(item);
    }

    public releaseAll(): void {
        [...this._active].forEach(item => this.release(item));
    }

    public getActiveItems(): T[] {
        return [...this._active];
    }

    get all(): readonly T[] {
        return this._all;
    }
}
