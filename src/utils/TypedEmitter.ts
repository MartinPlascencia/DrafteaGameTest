/**
 * Small event emitter with typed events, for objects that can have several instances
 * (a transport, a game session). Global, app-wide events still go through eventsSystem.
 *
 *   type Events = { ready: [welcome: Welcome], state: [state: string, old: string] };
 *   class Thing extends TypedEmitter<Events> { ... this.emit('ready', welcome); }
 *   thing.on('ready', welcome => ...);
 *
 * A listener that throws is logged and does not stop the others.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventMap = Record<string, any[]>;
export type Listener<Args extends unknown[]> = (...args: Args) => void;

export default class TypedEmitter<Events extends EventMap> {
    private _listeners: { [K in keyof Events]?: Set<Listener<Events[K]>> } = {};

    public on<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void {
        let set = this._listeners[event];
        if (!set) {
            set = new Set();
            this._listeners[event] = set;
        }
        set.add(listener);
    }

    public off<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void {
        this._listeners[event]?.delete(listener);
    }

    /** Listens once, then removes itself. */
    public once<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void {
        const wrapper: Listener<Events[K]> = (...args) => {
            this.off(event, wrapper);
            listener(...args);
        };
        this.on(event, wrapper);
    }

    public removeAllListeners(): void {
        this._listeners = {};
    }

    protected emit<K extends keyof Events>(event: K, ...args: Events[K]): void {
        // Copy, so a listener that removes itself doesn't skip the next one.
        [...(this._listeners[event] ?? [])].forEach(listener => {
            try {
                listener(...args);
            } catch (error) {
                console.error(`[${this.constructor.name}] "${String(event)}" listener threw:`, error);
            }
        });
    }
}
