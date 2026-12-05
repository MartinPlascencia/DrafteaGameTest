/**
 * Startup timings, to measure "first interactive" (the brief's 3 s target on a throttled connection).
 *
 *   startupTimings.mark('start-tappable');
 *
 * Each mark is a performance.mark (visible on DevTools' Performance tab, "Timings" track) and is
 * logged with:
 *  - the time since the page started loading (performance.now(): navigation start = 0, so it
 *    includes downloading the HTML and the JavaScript),
 *  - the bytes transferred so far over the network (HTML, JS, assets; the WebSocket is not included).
 * Test with DevTools' "Disable cache" on: cached files count as 0 bytes.
 */
class StartupTimings {
    private _rows: { moment: string, seconds: string, transferredKB: number }[] = [];

    public mark(name: string): void {
        if (typeof performance === 'undefined') return;
        performance.mark(name);
        const row = {
            moment: name,
            seconds: (performance.now() / 1000).toFixed(2),
            transferredKB: Math.round(StartupTimings._transferredBytes() / 1024),
        };
        this._rows.push(row);
        console.log(`[Startup] ${row.moment} at ${row.seconds} s (${row.transferredKB} KB transferred)`);
    }

    /** All marks so far as a table (call it from the console: startupTimings.print()). */
    public print(): void {
        console.table(this._rows);
    }

    private static _transferredBytes(): number {
        const entries = [
            ...performance.getEntriesByType('navigation'),
            ...performance.getEntriesByType('resource'),
        ] as PerformanceResourceTiming[];
        // Only finished downloads have a transferSize; it is 0 for files served from the cache.
        return entries.reduce((total, entry) => total + (entry.transferSize || 0), 0);
    }
}

const startupTimings = new StartupTimings();
export default startupTimings;

// Reachable from the DevTools console while measuring.
(window as unknown as { startupTimings: StartupTimings }).startupTimings = startupTimings;
