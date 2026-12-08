import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetStamps, fileIdentity, runKey } from './stamps.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stamps-'));

describe('fileIdentity', () => {
    it('hashes a small input, and knows a big one by size and modification time', () => {
        const dir = tmp();
        const file = path.join(dir, 'a.o2r');
        fs.writeFileSync(file, 'abcdef');
        expect(fileIdentity(file)).toMatch(/^[0-9a-f]{64}$/);
        const big = fileIdentity(file, 4);
        expect(big).toMatch(/^size 6, modified /);
        fs.utimesSync(file, new Date(0), new Date(1_000_000));
        expect(fileIdentity(file, 4)).not.toBe(big);
    });
});

describe('runKey', () => {
    it('names inputs relative to the picked folder, so a mods/ file is not its namesake', () => {
        const dir = tmp();
        fs.mkdirSync(path.join(dir, 'mods'));
        fs.writeFileSync(path.join(dir, 'x.o2r'), 'one');
        fs.writeFileSync(path.join(dir, 'mods/x.o2r'), 'two');
        const run = { coreVersion: 'v', code: 'c', gameId: 'g', pick: 'folder', inputRoot: dir };
        const top = runKey({ ...run, inputs: [path.join(dir, 'x.o2r')] });
        const mod = runKey({ ...run, inputs: [path.join(dir, 'mods/x.o2r')] });
        fs.writeFileSync(path.join(dir, 'mods/x.o2r'), 'one');
        expect(runKey({ ...run, inputs: [path.join(dir, 'mods/x.o2r')] })).not.toBe(top);
        expect(mod).not.toBe(top);
    });

    /* the module is the plugin's code too: a new build of it rebuilds every asset */
    it("changes with the plugin's WebAssembly", () => {
        const run = { coreVersion: 'v', code: 'c', gameId: 'g', pick: 'files', inputs: [] };
        const wasm = (byte: number) => [{ file: 'm.wasm', bytes: Uint8Array.of(0, 97, 115, byte) }];
        expect(runKey({ ...run, wasm: wasm(1) })).not.toBe(runKey({ ...run, wasm: wasm(2) }));
        expect(runKey({ ...run, wasm: wasm(1) })).not.toBe(runKey(run));
    });
});

describe('AssetStamps', () => {
    const written = { files: [], index: { entries: [], locations: [], notes: [], labels: [] } };

    it('saves by asset id, whatever order the assets finished in', () => {
        const saved = (order: string[]) => {
            const dir = tmp();
            const stamps = new AssetStamps(dir, 'k');
            for (const id of order) stamps.built(id, written);
            stamps.save();
            return fs.readFileSync(path.join(dir, '.extract-stamps.json'), 'utf8');
        };
        expect(saved(['b', 'c', 'a'])).toBe(saved(['a', 'b', 'c']));
    });

    /* a stamps file from before notes, or before labels, still loads: those lists are empty */
    it('reads a v3 stamp written before notes and labels existed', () => {
        const dir = tmp();
        const old = { key: 'k', files: ['maps/a.svg'], index: { entries: [], locations: ['a'] } };
        fs.writeFileSync(
            path.join(dir, '.extract-stamps.json'),
            JSON.stringify({ schemaVersion: 3, assets: { a: old } }),
        );
        expect(new AssetStamps(dir, 'k').indexOf('a')).toEqual({
            entries: [],
            locations: ['a'],
            notes: [],
            labels: [],
        });
    });

    /* on 2026-12-06 a run over an empty folder emptied Super Mario 64's manifest.json; every map
     * file was still there, so the rebuild called 27 of 28 assets up to date and left the map blank */
    it('rebuilds an asset whose locations are gone from manifest.json, though its files remain', () => {
        const dir = tmp();
        fs.mkdirSync(path.join(dir, 'maps'));
        fs.writeFileSync(path.join(dir, 'maps/a.svg'), '<svg/>');
        const stamp = {
            key: 'k',
            files: ['manifest.json', 'maps/a.svg'],
            index: { entries: [], locations: ['a'] },
        };
        fs.writeFileSync(
            path.join(dir, '.extract-stamps.json'),
            JSON.stringify({ schemaVersion: 3, assets: { a: stamp } }),
        );
        const manifest = (locations: Record<string, unknown>) =>
            fs.writeFileSync(
                path.join(dir, 'manifest.json'),
                JSON.stringify({ schemaVersion: 1, locations }),
            );
        manifest({});
        expect(new AssetStamps(dir, 'k').isUpToDate('a')).toBe(false);
        manifest({ a: { name: 'A' } });
        expect(new AssetStamps(dir, 'k').isUpToDate('a')).toBe(true);
        /* contract 4: one whose pins carry retired fields is rebuilt, not read */
        manifest({
            a: { name: 'A', map: { layers: [{ landmarks: [{ id: 'c', chestFlag: 3 }] }] } },
        });
        expect(new AssetStamps(dir, 'k').isUpToDate('a')).toBe(false);
    });

    it('refuses the files of an asset it has no stamp for', () => {
        const stamps = new AssetStamps(tmp(), 'k');
        stamps.built('a', { ...written, files: ['atlases/a.png'] });
        expect(stamps.getFiles('a')).toEqual(['atlases/a.png']);
        expect(() => stamps.getFiles('b')).toThrow('b has no stamp');
    });
});
