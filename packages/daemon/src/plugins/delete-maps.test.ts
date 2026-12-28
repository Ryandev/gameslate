import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { folderBytes } from '../cli/uninstall.js';
import { lastRunOf, readMapsBuilt, recordRun, type AssetCode } from '../assets/build-record.js';
import { deleteMaps, type DeleteMapsDeps } from './delete-maps.js';

/* Delete a game's built maps (SETTINGS-690 to 695), on a real temporary folder. */

const SHA = 'a'.repeat(64);
const CODE: AssetCode = { pluginId: 'zelda', name: 'Zelda', version: '1.0.0', sha256: SHA };

let root = '';
let mapsDir = '';
let outside = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-delmaps-'));
    mapsDir = path.join(root, 'maps');
    outside = path.join(root, 'outside');
    fs.mkdirSync(mapsDir);
    fs.mkdirSync(outside);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const put = (file: string, bytes: number) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(bytes, 1));
};

/* a built game: parts of several sizes in nested folders, and the record of a whole run */
function build(gameId: string): string {
    const dir = path.join(mapsDir, gameId);
    put(path.join(dir, 'manifest.json'), 100);
    put(path.join(dir, 'maps', 'a', 'floor.webp'), 5000);
    put(path.join(dir, 'maps', 'b.bin'), 700);
    recordRun(dir, { outcome: 'done', built: 3, replacedAll: true }, CODE, new Date());
    return dir;
}

const deps = (over: Partial<DeleteMapsDeps> = {}): DeleteMapsDeps => ({
    mapsDir,
    buildingGame: () => null,
    installedCode: () => CODE,
    ...over,
});

describe('deleteMaps', () => {
    it('SETTINGS-691: a path or anything but a plain id is refused and nothing is removed', async () => {
        const dir = build('zelda');
        put(path.join(outside, 'keep.txt'), 10);
        for (const id of ['../outside', 'a/b', '..', '.', '', 'zelda/', '..\\outside', 'ze lda']) {
            expect(await deleteMaps(deps(), id)).toEqual({ kind: 'not-an-id' });
        }
        expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
        expect(fs.existsSync(path.join(outside, 'keep.txt'))).toBe(true);
    });

    it('SETTINGS-691: an id with no folder of maps is "nothing-built", also with no maps folder at all', async () => {
        build('zelda');
        expect(await deleteMaps(deps(), 'other')).toEqual({ kind: 'nothing-built' });
        expect(await deleteMaps(deps({ mapsDir: path.join(root, 'none') }), 'zelda')).toEqual({
            kind: 'nothing-built',
        });
        expect(fs.existsSync(path.join(mapsDir, 'zelda', 'manifest.json'))).toBe(true);
    });

    it('SETTINGS-692: a link inside the folder goes as a link and what it points at survives', async () => {
        const dir = build('zelda');
        put(path.join(outside, 'precious', 'save.dat'), 50);
        put(path.join(outside, 'file.txt'), 20);
        fs.symlinkSync(path.join(outside, 'precious'), path.join(dir, 'maps', 'dirlink'), 'dir');
        fs.symlinkSync(path.join(outside, 'file.txt'), path.join(dir, 'filelink'));
        const answer = await deleteMaps(deps(), 'zelda');
        expect(answer.kind).toBe('deleted');
        expect(fs.existsSync(path.join(dir, 'maps'))).toBe(false);
        expect(fs.existsSync(path.join(dir, 'filelink'))).toBe(false);
        expect(fs.readFileSync(path.join(outside, 'precious', 'save.dat')).length).toBe(50);
        expect(fs.readFileSync(path.join(outside, 'file.txt')).length).toBe(20);
    });

    it('SETTINGS-692: a maps folder that is itself a link is refused and neither it nor its target changes', async () => {
        put(path.join(outside, 'target', 'x.bin'), 30);
        fs.symlinkSync(path.join(outside, 'target'), path.join(mapsDir, 'zelda'), 'dir');
        expect(await deleteMaps(deps(), 'zelda')).toEqual({ kind: 'not-a-folder' });
        expect(fs.lstatSync(path.join(mapsDir, 'zelda')).isSymbolicLink()).toBe(true);
        expect(fs.existsSync(path.join(outside, 'target', 'x.bin'))).toBe(true);
    });

    it('SETTINGS-693: while that game builds nothing is removed, and another game building changes nothing', async () => {
        const dir = build('zelda');
        build('mario');
        expect(await deleteMaps(deps({ buildingGame: () => 'zelda' }), 'zelda')).toEqual({
            kind: 'building',
        });
        expect(fs.existsSync(path.join(dir, 'maps', 'b.bin'))).toBe(true);
        const other = await deleteMaps(deps({ buildingGame: () => 'mario' }), 'zelda');
        expect(other.kind).toBe('deleted');
    });

    it('SETTINGS-693: a build of the game begun by another live program holds the delete', async () => {
        const dir = build('zelda');
        fs.writeFileSync(
            path.join(dir, '.last-build.json'),
            JSON.stringify({
                schemaVersion: 1,
                builtAt: null,
                /* a live process that isn't this one: the test runner's parent */
                started: { sha256: SHA, at: new Date().toISOString(), pid: process.ppid },
            }),
        );
        expect(lastRunOf(dir)?.runningElsewhere).toBe(true);
        expect(await deleteMaps(deps(), 'zelda')).toEqual({ kind: 'building' });
        expect(fs.existsSync(path.join(dir, 'maps', 'b.bin'))).toBe(true);
    });

    it('SETTINGS-694: freedBytes is the folder as Storage measures it, and what is left is the small record', async () => {
        const dir = build('zelda');
        const before = await folderBytes(dir);
        const answer = await deleteMaps(deps(), 'zelda');
        const after = await folderBytes(dir);
        expect(answer).toEqual({ kind: 'deleted', freedBytes: before - after });
        expect(before).toBeGreaterThan(5800);
        expect(after).toBeGreaterThan(0);
        expect(after).toBeLessThan(1000);
        expect(fs.readdirSync(dir)).toEqual(['.last-build.json']);
    });

    it('SETTINGS-694: a file hard-linked twice is counted once, as Storage counts it', async () => {
        const dir = build('zelda');
        fs.linkSync(path.join(dir, 'maps', 'a', 'floor.webp'), path.join(dir, 'maps', 'twin.webp'));
        const before = await folderBytes(dir);
        const answer = await deleteMaps(deps(), 'zelda');
        expect(answer).toEqual({
            kind: 'deleted',
            freedBytes: before - (await folderBytes(dir)),
        });
    });

    it('SETTINGS-695: the maps are then "none", and the build on launch is told no, until the asset code changes', async () => {
        const dir = build('zelda');
        await deleteMaps(deps(), 'zelda');
        expect(readMapsBuilt(dir, CODE)).toEqual({ state: 'none' });
        const last = lastRunOf(dir);
        expect(last).toMatchObject({ unfinished: false, outcome: 'cancelled', sha256: SHA });
    });

    it('SETTINGS-695: a game no plugin builds keeps nothing: its folder goes whole', async () => {
        const dir = build('gone');
        const answer = await deleteMaps(deps({ installedCode: () => null }), 'gone');
        expect(answer.kind).toBe('deleted');
        expect(fs.existsSync(dir)).toBe(false);
        expect(fs.readdirSync(mapsDir)).toEqual([]);
    });
});
