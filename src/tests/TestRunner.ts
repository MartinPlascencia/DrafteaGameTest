/**
 * Tiny in-browser test runner (no dependencies).
 *
 *   const runner = new TestRunner(document.getElementById('results')!);
 *   runner.test('does something', async () => { assert(1 + 1 === 2, 'math works'); });
 *   await runner.run();
 *
 * Tests run one after another, in the order they were added.
 */
type TestFn = () => void | Promise<void>;

type TestCase = {
    name: string,
    fn: TestFn,
    timeoutMs: number,
}

export type TestResults = {
    passed: number,
    failed: number,
    skipped: number,
}

/** Throw it (or call skip()) inside a test to mark it as skipped instead of failed. */
export class SkipError extends Error {}

export function skip(reason: string): never {
    throw new SkipError(reason);
}

export function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}

export function assertEqual<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected) {
        throw new Error(`${message}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
    }
}

export function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Rejects if the promise takes longer than timeoutMs. */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${message} (timed out after ${timeoutMs}ms)`)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export default class TestRunner {
    private _tests: TestCase[] = [];
    private _output: HTMLElement;

    constructor(output: HTMLElement) {
        this._output = output;
    }

    public test(name: string, fn: TestFn, timeoutMs: number = 8000): void {
        this._tests.push({ name, fn, timeoutMs });
    }

    public async run(): Promise<TestResults> {
        const results: TestResults = { passed: 0, failed: 0, skipped: 0 };
        console.group('Tests');

        for (const test of this._tests) {
            const row = this._addRow(test.name);
            const start = performance.now();
            try {
                await withTimeout(Promise.resolve().then(test.fn), test.timeoutMs, 'Test did not finish');
                const ms = Math.round(performance.now() - start);
                results.passed++;
                this._setRow(row, 'pass', '✔', test.name, ms);
                console.log(`✔ ${test.name} (${ms}ms)`);
            } catch (error) {
                const ms = Math.round(performance.now() - start);
                const message = error instanceof Error ? error.message : String(error);
                if (error instanceof SkipError) {
                    results.skipped++;
                    this._setRow(row, 'skip', '–', test.name, ms, `skipped: ${message}`);
                    console.warn(`– ${test.name}: skipped, ${message}`);
                } else {
                    results.failed++;
                    this._setRow(row, 'fail', '✘', test.name, ms, message);
                    console.error(`✘ ${test.name}\n${message}`);
                }
            }
        }

        console.groupEnd();
        return results;
    }

    private _addRow(name: string): HTMLElement {
        const row = document.createElement('div');
        this._output.appendChild(row);
        this._setRow(row, 'running', '…', name);
        return row;
    }

    private _setRow(row: HTMLElement, status: string, mark: string, name: string, ms?: number, detail?: string): void {
        row.className = `test ${status}`;
        row.innerHTML = '';
        const line = document.createElement('div');
        line.innerHTML = `<span class="mark">${mark}</span> `;
        line.append(name);
        if (ms !== undefined) {
            const time = document.createElement('span');
            time.className = 'ms';
            time.textContent = ` (${ms}ms)`;
            line.appendChild(time);
        }
        row.appendChild(line);
        if (detail) {
            const info = document.createElement('div');
            info.className = 'detail';
            info.textContent = detail;
            row.appendChild(info);
        }
    }
}
