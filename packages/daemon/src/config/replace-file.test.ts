import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import { FsAssetStore } from '../assets/store.js';
import { ASSETS_MANIFEST, MANIFEST } from '../assets/writer.js';
import {
    FileInUseError,
    REPLACE_WAITS_MS,
    replaceFile,
    WORKER_REPLACE_WAITS_MS,
} from './replace-file.js';

/* the daemon asks the current OS: Linux here, where there is none (a Mac, which GameSlate doesn't
 * support) */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor(daemonOs.platform) };
});

const daemonOs = vi.hoisted<{ platform: 'linux' | 'win32' }>(() => ({ platform: 'linux' }));

/* a synchronous wait stops the daemon's one thread, so the whole wait is kept short */
const MAX_BLOCKED_MS = 200;

const FOLDER = '/home/user/GameSlate/maps/manifest.json';

function refused(code: string): NodeJS.ErrnoException {
    return Object.assign(
        new Error(`${code}: operation refused, rename '${FOLDER}.tmp' -> '${FOLDER}'`),
        {
            code,
        },
    );
}

/* a rename that is refused `times` times, as Windows does while a page is being sent the file */
function busyFor(times: number, code = 'EPERM') {
    const calls: string[] = [];
    let left = times;
    return {
        calls,
        rename: (from: string, to: string): void => {
            calls.push(`${from}>${to}`);
            if (left > 0) {
                left -= 1;
                throw refused(code);
            }
        },
    };
}

function clock() {
    const waits: number[] = [];
    return { waits, sleepMs: (ms: number) => waits.push(ms) };
}

describe('replacing a file that is in use', () => {
    it.each(['EPERM', 'EACCES', 'EBUSY'])(
        'ASSETS-60: a replace refused with %s goes through once the file is free',
        code => {
            const fake = busyFor(3, code);
            const time = clock();
            replaceFile('a.tmp', 'a', {
                rename: fake.rename,
                sleepMs: time.sleepMs,
                windows: true,
            });
            expect(fake.calls).toHaveLength(4);
            expect(time.waits).toEqual(REPLACE_WAITS_MS.slice(0, 3));
        },
    );

    it('ASSETS-65: the waits block the daemon for at most a fifth of a second per replace', () => {
        expect(REPLACE_WAITS_MS.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(MAX_BLOCKED_MS);
    });

    it('ASSETS-65: with no clock given, the real wait really waits the interval', () => {
        const fake = busyFor(1);
        const first = REPLACE_WAITS_MS[0] ?? 0;
        const before = performance.now();
        replaceFile('a.tmp', 'a', { rename: fake.rename, windows: true });
        const waited = performance.now() - before;
        expect(fake.calls).toHaveLength(2);
        expect(waited).toBeGreaterThanOrEqual(first - 1);
        expect(waited).toBeLessThan(first + 2000);
    });

    it('ASSETS-61: the wait is bounded, and the words name no path', () => {
        const fake = busyFor(1000);
        const time = clock();
        let thrown: unknown;
        try {
            replaceFile('a.tmp', 'a', {
                rename: fake.rename,
                sleepMs: time.sleepMs,
                windows: true,
            });
        } catch (e) {
            thrown = e;
        }
        expect(thrown).toBeInstanceOf(FileInUseError);
        const text = JSON.stringify([
            thrown instanceof Error ? thrown.message : '',
            String(thrown),
        ]);
        expect(text).not.toContain('/home/user');
        expect(text).not.toContain('manifest.json');
        expect(text).not.toMatch(/EPERM|rename/);
        /* a second screen is the point of GameSlate, so closing it is never the advice */
        expect(text).toMatch(/Try again/);
        expect(text).not.toMatch(/close/i);
        expect(fake.calls).toHaveLength(REPLACE_WAITS_MS.length + 1);
        const total = time.waits.reduce((a, b) => a + b, 0);
        expect(total).toBeGreaterThan(100);
        expect(total).toBeLessThanOrEqual(MAX_BLOCKED_MS);
    });

    it('ASSETS-61: with no clock given, the real wait is used and the replace still ends', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-replace-'));
        try {
            const from = path.join(dir, 'a.tmp');
            const to = path.join(dir, 'a');
            fs.writeFileSync(from, 'new');
            replaceFile(from, to);
            expect(fs.readFileSync(to, 'utf8')).toBe('new');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it.each(['EPERM', 'EACCES', 'EBUSY'])(
        'ASSETS-66: off Windows, a %s refusal is a real one: no wait, and the original error',
        code => {
            const fake = busyFor(5, code);
            const time = clock();
            expect(() =>
                replaceFile('a.tmp', 'a', {
                    rename: fake.rename,
                    sleepMs: time.sleepMs,
                    windows: false,
                }),
            ).toThrow(new RegExp(`^${code}: operation refused`));
            expect(fake.calls).toHaveLength(1);
            expect(time.waits).toEqual([]);
        },
    );

    /* one refused try on the OS the daemon is given; what was thrown, and the waits made */
    function refusedOnce(platform: 'linux' | 'win32') {
        daemonOs.platform = platform;
        const fake = busyFor(1);
        const time = clock();
        try {
            replaceFile('a.tmp', 'a', { rename: fake.rename, sleepMs: time.sleepMs });
            return { thrown: undefined, waits: time.waits };
        } catch (thrown) {
            return { thrown, waits: time.waits };
        } finally {
            daemonOs.platform = 'linux';
        }
    }

    it("ASSETS-66: with no flag given, on the daemon's Linux the refusal stands", () => {
        const result = refusedOnce('linux');
        expect(String(result.thrown)).toMatch(/EPERM/);
        expect(result.waits).toEqual([]);
    });

    it("ASSETS-66: with no flag given, on the daemon's Windows the replace waits and goes through", () => {
        const result = refusedOnce('win32');
        expect(result.thrown).toBeUndefined();
        expect(result.waits).toHaveLength(1);
    });

    it('ASSETS-62: a disk that is full is not tried again either', () => {
        const fake = busyFor(5, 'ENOSPC');
        const time = clock();
        expect(() =>
            replaceFile('a.tmp', 'a', {
                rename: fake.rename,
                sleepMs: time.sleepMs,
                windows: true,
            }),
        ).toThrow(/ENOSPC/);
        expect(fake.calls).toHaveLength(1);
        expect(time.waits).toEqual([]);
    });

    it('ASSETS-62: any other refusal is not tried again', () => {
        const fake = busyFor(5, 'ENOENT');
        const time = clock();
        expect(() =>
            replaceFile('a.tmp', 'a', {
                rename: fake.rename,
                sleepMs: time.sleepMs,
                windows: true,
            }),
        ).toThrow(/ENOENT/);
        expect(fake.calls).toHaveLength(1);
        expect(time.waits).toEqual([]);
    });
});

describe('the asset store replaces through it', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });

    /* the writer saves each of its two manifests through the store's writeAtomic, by these names */
    it.each([MANIFEST, ASSETS_MANIFEST])(
        'ASSETS-63: writeAtomic of %s carries on past a replace that is refused for a moment',
        file => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
            dirs.push(dir);
            const fake = busyFor(2);
            const store = new FsAssetStore(dir, {
                rename: (from, to) => {
                    fake.rename(from, to);
                    fs.renameSync(from, to);
                },
                sleepMs: () => undefined,
                windows: true,
            });
            store.writeAtomic(file, '{"a":1}\n');
            expect(store.readText(file)).toBe('{"a":1}\n');
            expect(fake.calls).toHaveLength(3);
        },
    );
    it('ASSETS-68: the store waits as long as a build worker can, and the wait stops after that', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        dirs.push(dir);
        const waits: number[] = [];
        const fake = busyFor(Number.POSITIVE_INFINITY);
        const store = new FsAssetStore(dir, {
            rename: fake.rename,
            sleepMs: ms => void waits.push(ms),
            windows: true,
        });
        expect(() => store.writeAtomic(MANIFEST, '{}\n')).toThrow(
            new FileInUseError(
                'Windows still had a map file open. Build the maps again: what is built is kept.',
            ),
        );
        expect(waits).toEqual([...WORKER_REPLACE_WAITS_MS]);
        expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1000);
    });
});
