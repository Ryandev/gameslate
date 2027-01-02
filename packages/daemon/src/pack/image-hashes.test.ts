import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageHashes, MAX_SAVED_IMAGES, UNHASHABLE_RETRY_MS } from './image-hashes.js';

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function tmp(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-image-hashes-'));
    dirs.push(dir);
    return dir;
}

const SHA1 = 'c'.repeat(40);
const WHOLE_SECOND = 1_700_000_000;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

/* an image whose hashing the test settles by hand */
function image(filePath: string) {
    let settle: { resolve: (sha1: string) => void; reject: (e: Error) => void } | null = null;
    const sha1 = vi.fn(
        () =>
            new Promise<string>((resolve, reject) => {
                settle = { resolve, reject };
            }),
    );
    return {
        path: filePath,
        sha1,
        /* hashing starts a tick after it's asked for, and its result lands a tick after it ends */
        resolve: async (value: string) => {
            await tick();
            settle?.resolve(value);
            await tick();
        },
        reject: async (e: Error) => {
            await tick();
            settle?.reject(e);
            await tick();
        },
    };
}

describe('ImageHashes', () => {
    it('SETTINGS-49: hashes off the hot path: hashing at first, then the sha1, read once', async () => {
        const file = path.join(tmp(), 'game.z64');
        fs.writeFileSync(file, 'rom');
        const hashes = new ImageHashes({ file: null, log: () => {} });
        const game = image(file);
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashing' });
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashing' });
        await game.resolve(SHA1);
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashed', sha1: SHA1 });
        expect(game.sha1).toHaveBeenCalledTimes(1);
    });

    it("SETTINGS-49: a relaunch (a new process) doesn't hash an unchanged file again; a changed one is", async () => {
        const dir = tmp();
        const file = path.join(dir, 'disc.bin');
        const saved = path.join(dir, 'state', 'image-hashes.json');
        fs.writeFileSync(file, 'disc');
        const first = image(file);
        const daemon = new ImageHashes({ file: saved, log: () => {} });
        daemon.sha1Of(first);
        await first.resolve(SHA1);
        expect((fs.statSync(saved).mode & 0o777).toString(8)).toBe('600');

        const relaunch = image(file);
        const wrapper = new ImageHashes({ file: saved, log: () => {} });
        expect(wrapper.sha1Of(relaunch)).toEqual({ state: 'hashed', sha1: SHA1 });
        await tick();
        expect(relaunch.sha1).not.toHaveBeenCalled();

        /* the same path, another file of another size */
        fs.writeFileSync(file, 'another disc');
        const changed = image(file);
        expect(new ImageHashes({ file: saved, log: () => {} }).sha1Of(changed)).toEqual({
            state: 'hashing',
        });
        await tick();
        expect(changed.sha1).toHaveBeenCalledTimes(1);
    });

    it("SETTINGS-49: hashes again when another file its sha1 covers changes, not only its own (a disc's later track)", async () => {
        const dir = tmp();
        const first = path.join(dir, 'track03.bin');
        const later = path.join(dir, 'track05.bin');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(first, 'ip.bin');
        fs.writeFileSync(later, 'boot');
        fs.utimesSync(first, WHOLE_SECOND, WHOLE_SECOND);
        const disc = { ...image(first), otherFiles: [later] };
        new ImageHashes({ file: saved, log: () => {} }).sha1Of(disc);
        await disc.resolve(SHA1);
        const unchanged = { ...image(first), otherFiles: [later] };
        expect(new ImageHashes({ file: saved, log: () => {} }).sha1Of(unchanged)).toEqual({
            state: 'hashed',
            sha1: SHA1,
        });
        await new Promise(resolve => setTimeout(resolve, 20));
        /* the same size, its times kept: only its ctime moves */
        fs.writeFileSync(later, 'BOOT');
        fs.utimesSync(later, WHOLE_SECOND, WHOLE_SECOND);
        const patched = { ...image(first), otherFiles: [later] };
        expect(new ImageHashes({ file: saved, log: () => {} }).sha1Of(patched)).toEqual({
            state: 'hashing',
        });
        fs.rmSync(later);
        const gone = { ...image(first), otherFiles: [later] };
        expect(new ImageHashes({ file: null, log: () => {} }).sha1Of(gone)).toMatchObject({
            state: 'failed',
        });
    });

    /* review (test quality, correctness 2026-12-13): a same-size rewrite reused the old sha1
     * unless the times are in the key; a copy that keeps its mtime still changes its ctime */
    it.each([
        [
            'a same-size rewrite with a new mtime',
            (f: string) => {
                fs.writeFileSync(f, 'DISC');
                fs.utimesSync(f, new Date(), new Date(Date.now() + 60_000));
            },
        ],
        [
            'a same-size rewrite that keeps its mtime',
            (f: string) => {
                fs.writeFileSync(f, 'DISC');
                fs.utimesSync(f, WHOLE_SECOND, WHOLE_SECOND);
            },
        ],
    ])('SETTINGS-49: hashes again after %s', async (_, rewrite) => {
        const dir = tmp();
        const file = path.join(dir, 'disc.bin');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(file, 'disc');
        /* a time a copy can keep exactly (cp -p, rsync -t) */
        fs.utimesSync(file, WHOLE_SECOND, WHOLE_SECOND);
        const first = image(file);
        new ImageHashes({ file: saved, log: () => {} }).sha1Of(first);
        await first.resolve(SHA1);
        await new Promise(resolve => setTimeout(resolve, 20));
        rewrite(file);
        const again = image(file);
        expect(new ImageHashes({ file: saved, log: () => {} }).sha1Of(again)).toEqual({
            state: 'hashing',
        });
        await tick();
        expect(again.sha1).toHaveBeenCalledTimes(1);
    });

    it('keeps one saved entry per path: the newest', async () => {
        const dir = tmp();
        const file = path.join(dir, 'disc.bin');
        const saved = path.join(dir, 'image-hashes.json');
        const hashes = new ImageHashes({ file: saved, log: () => {} });
        fs.writeFileSync(file, 'disc');
        const first = image(file);
        hashes.sha1Of(first);
        await first.resolve(SHA1);
        fs.writeFileSync(file, 'another disc');
        const second = image(file);
        hashes.sha1Of(second);
        await second.resolve('d'.repeat(40));
        const kept: { images: Array<{ path: string; size: number; sha1: string }> } = JSON.parse(
            fs.readFileSync(saved, 'utf8'),
        );
        expect(kept.images.map(i => [i.size, i.sha1])).toEqual([[12, 'd'.repeat(40)]]);
    });

    it('SETTINGS-534: a name with a newline or an escape is one plain journal line', async () => {
        const dir = tmp();
        const file = path.join(dir, 'bad\nname\u001b[31m.z64');
        fs.writeFileSync(file, 'rom');
        const lines: string[] = [];
        const hashes = new ImageHashes({ file: null, log: l => lines.push(l) });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error(`${file}: EIO`));
        hashes.sha1Of(game);
        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toMatch(/\p{Cc}/u);
        expect(lines[0]).not.toContain(dir);
    });

    it('SETTINGS-49: an image that failed to hash is not read again until it changes, and the failure is never written to the file', async () => {
        const dir = tmp();
        const file = path.join(dir, 'game.z64');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(file, 'rom');
        const hashes = new ImageHashes({ file: saved, log: () => {} });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error('EIO'));
        for (let look = 0; look < 3; look++) {
            expect(hashes.sha1Of(game)).toMatchObject({ state: 'failed' });
        }
        await tick();
        expect(game.sha1).toHaveBeenCalledTimes(1);
        expect(fs.existsSync(saved)).toBe(false);
        /* the file changed (a new size): it is tried again */
        fs.writeFileSync(file, 'a longer rom');
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashing' });
        await tick();
        expect(game.sha1).toHaveBeenCalledTimes(2);
        /* a later daemon run starts with none remembered */
        const next = new ImageHashes({ file: saved, log: () => {} });
        const again = image(file);
        expect(next.sha1Of(again)).toEqual({ state: 'hashing' });
    });

    it('SETTINGS-534: a failed read is tried again after a minute on the monotonic clock, not before, and a good read then gives the sha1', async () => {
        const dir = tmp();
        const file = path.join(dir, 'game.z64');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(file, 'rom');
        let clock = 5_000;
        const lines: string[] = [];
        const hashes = new ImageHashes({ file: saved, log: l => lines.push(l), now: () => clock });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error('EIO'));
        clock += UNHASHABLE_RETRY_MS - 1;
        expect(hashes.sha1Of(game)).toMatchObject({ state: 'failed' });
        await tick();
        expect(game.sha1).toHaveBeenCalledTimes(1);
        clock += 1;
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashing' });
        await game.resolve(SHA1);
        expect(game.sha1).toHaveBeenCalledTimes(2);
        expect(hashes.sha1Of(game)).toEqual({ state: 'hashed', sha1: SHA1 });
        expect(lines).toHaveLength(1);
    });

    it('SETTINGS-534: a read that keeps failing is said once, and tried once a minute, never saved', async () => {
        const dir = tmp();
        const file = path.join(dir, 'game.z64');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(file, 'rom');
        let clock = 0;
        const lines: string[] = [];
        const hashes = new ImageHashes({ file: saved, log: l => lines.push(l), now: () => clock });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error('EIO'));
        clock += UNHASHABLE_RETRY_MS;
        hashes.sha1Of(game);
        await game.reject(new Error('EIO'));
        expect(hashes.sha1Of(game)).toMatchObject({ state: 'failed' });
        expect(game.sha1).toHaveBeenCalledTimes(2);
        expect(lines).toHaveLength(1);
        expect(fs.existsSync(saved)).toBe(false);
    });

    it('SETTINGS-534: with the real clock (none passed) a failure is remembered, and a minute later is tried again', async () => {
        const file = path.join(tmp(), 'game.z64');
        fs.writeFileSync(file, 'rom');
        const hashes = new ImageHashes({ file: null, log: () => {} });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error('EIO'));
        expect(hashes.sha1Of(game)).toMatchObject({ state: 'failed' });
        expect(game.sha1).toHaveBeenCalledTimes(1);
        /* steps the real clock's source: performance.now, which monotonicMs reads */
        const real = performance.now();
        const spy = vi.spyOn(performance, 'now').mockReturnValue(real + UNHASHABLE_RETRY_MS);
        try {
            expect(hashes.sha1Of(game)).toEqual({ state: 'hashing' });
        } finally {
            spy.mockRestore();
        }
        await tick();
        expect(game.sha1).toHaveBeenCalledTimes(2);
    });

    it('SETTINGS-49: says why an image can not be hashed, by its name, and says it once', async () => {
        const dir = tmp();
        const file = path.join(dir, 'game.z64');
        fs.writeFileSync(file, 'rom');
        const lines: string[] = [];
        const hashes = new ImageHashes({ file: null, log: l => lines.push(l) });
        const game = image(file);
        hashes.sha1Of(game);
        await game.reject(new Error(`${file} couldn't be hashed: EIO`));
        expect(hashes.sha1Of(game)).toEqual({
            state: 'failed',
            reason: "game.z64 couldn't be hashed: game.z64 couldn't be hashed: EIO",
        });
        /* the journal gets the base name, not the folders (SETTINGS-534) */
        expect(lines).toEqual([
            "[images] game.z64 couldn't be hashed: game.z64 couldn't be hashed: EIO",
        ]);
        /* a later look gives the same failure and says nothing more */
        expect(hashes.sha1Of(game)).toMatchObject({ state: 'failed' });
        expect(lines).toHaveLength(1);
        expect(hashes.sha1Of(image(path.join(dir, 'gone.z64')))).toEqual({
            state: 'failed',
            reason: expect.stringMatching(/^gone\.z64 couldn't be hashed: ENOENT/),
        });
    });

    it('SETTINGS-49: fails an image whose hashing throws at once, rather than throw itself', async () => {
        const file = path.join(tmp(), 'game.z64');
        fs.writeFileSync(file, 'rom');
        const hashes = new ImageHashes({ file: null, log: () => {} });
        const throwing = {
            path: file,
            sha1: () => {
                throw new Error('no reader');
            },
        };
        expect(hashes.sha1Of(throwing)).toEqual({ state: 'hashing' });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(hashes.sha1Of(throwing)).toEqual({
            state: 'failed',
            reason: "game.z64 couldn't be hashed: no reader",
        });
    });

    it('SETTINGS-49: says a damaged hash file is damaged, rather than trust or drop it', async () => {
        const dir = tmp();
        const file = path.join(dir, 'game.z64');
        const saved = path.join(dir, 'image-hashes.json');
        fs.writeFileSync(file, 'rom');
        fs.writeFileSync(saved, '{"version":1,"images":[{"path":1}]}');
        const game = image(file);
        expect(new ImageHashes({ file: saved, log: () => {} }).sha1Of(game)).toEqual({
            state: 'failed',
            reason: 'the image hashes in image-hashes.json are damaged (delete the file to hash again)',
        });
        await tick();
        expect(game.sha1).not.toHaveBeenCalled();
    });

    /* 257 images hashed and saved one by one, each a file write: 0.9 s alone, past vitest's 5 s
     * default in a loaded full check (2026-12-13). The timeout is room, not a budget. */
    const SAVE_ALL_TIMEOUT_MS = 30_000;
    it(
        'keeps the most recent images and says when one could not be saved',
        async () => {
            const dir = tmp();
            const saved = path.join(dir, 'image-hashes.json');
            const hashes = new ImageHashes({ file: saved, log: () => {} });
            for (let i = 0; i <= MAX_SAVED_IMAGES; i++) {
                const file = path.join(dir, `${i}.z64`);
                fs.writeFileSync(file, String(i));
                const game = image(file);
                hashes.sha1Of(game);
                await game.resolve(SHA1);
            }
            const kept: { images: Array<{ path: string }> } = JSON.parse(
                fs.readFileSync(saved, 'utf8'),
            );
            expect(kept.images).toHaveLength(MAX_SAVED_IMAGES);
            expect(kept.images[0]?.path).toBe(path.join(dir, '1.z64'));

            /* a folder it may not write to: the sha1 is still used */
            const lines: string[] = [];
            const readOnly = path.join(dir, 'read-only');
            fs.mkdirSync(readOnly, { mode: 0o500 });
            const blocked = new ImageHashes({
                file: path.join(readOnly, 'image-hashes.json'),
                log: l => lines.push(l),
            });
            const game = image(path.join(dir, '0.z64'));
            blocked.sha1Of(game);
            await game.resolve(SHA1);
            fs.chmodSync(readOnly, 0o700);
            expect(blocked.sha1Of(game)).toEqual({ state: 'hashed', sha1: SHA1 });
            expect(lines).toEqual([
                expect.stringMatching(/^\[images\] [^/]*0\.z64's sha1 wasn't saved: EACCES/),
            ]);
        },
        SAVE_ALL_TIMEOUT_MS,
    );
});
