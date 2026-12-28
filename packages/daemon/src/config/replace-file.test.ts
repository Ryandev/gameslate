import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsAssetStore } from '../assets/store.js';
import { FileInUseError, REPLACE_WAITS_MS, replaceFile } from './replace-file.js';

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
            replaceFile('a.tmp', 'a', { rename: fake.rename, sleepMs: time.sleepMs });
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
        replaceFile('a.tmp', 'a', { rename: fake.rename });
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
            replaceFile('a.tmp', 'a', { rename: fake.rename, sleepMs: time.sleepMs });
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

    it('ASSETS-62: any other refusal is not tried again', () => {
        const fake = busyFor(5, 'ENOENT');
        const time = clock();
        expect(() =>
            replaceFile('a.tmp', 'a', { rename: fake.rename, sleepMs: time.sleepMs }),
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

    it('ASSETS-63: writeAtomic carries on past a replace that is refused for a moment', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        dirs.push(dir);
        const fake = busyFor(2);
        const store = new FsAssetStore(dir, {
            rename: (from, to) => {
                fake.rename(from, to);
                fs.renameSync(from, to);
            },
            sleepMs: () => undefined,
        });
        store.writeAtomic('manifest.json', '{"a":1}\n');
        expect(store.readText('manifest.json')).toBe('{"a":1}\n');
        expect(fake.calls).toHaveLength(3);
    });
});
