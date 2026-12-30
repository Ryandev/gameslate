import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { FloorplanDrawingSchema, floorplanToSvg } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { AssetStamps, OUTPUT_LAYOUT_VERSION, fileIdentity, runKey } from './stamps.js';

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

describe('AssetStamps: what the stamps cover (SETTINGS-190)', () => {
    const index = (locations: string[]) => ({
        entries: [],
        locations,
        notes: [],
        labels: [],
        sharedLayers: [],
    });
    const made = (key: string) => {
        const stamps = new AssetStamps(tmp(), key);
        stamps.built('a', { files: [], index: index(['m1']) });
        stamps.built('b', { files: [], index: index(['m2']) });
        return stamps;
    };

    it('no stamps at all match nothing', () => {
        expect(new AssetStamps(tmp(), 'k').allMatchKey()).toBe(false);
    });

    it('every stamp carrying the key matches, and one of another key, or one that failed, does not', () => {
        expect(made('k').allMatchKey()).toBe(true);
        const failed = made('k');
        failed.failed('b');
        expect(failed.allMatchKey()).toBe(false);
    });

    it('covers a location only when a stamp carrying the key lists it', () => {
        const stamps = made('k');
        expect(stamps.coversLocations(['m1', 'm2'])).toBe(true);
        expect(stamps.coversLocations(['m1', 'older'])).toBe(false);
        stamps.failed('b');
        expect(stamps.coversLocations(['m2'])).toBe(false);
        expect(stamps.coversLocations([])).toBe(true);
    });
});

describe('AssetStamps', () => {
    const written = {
        files: [],
        index: { entries: [], locations: [], notes: [], labels: [], sharedLayers: [] },
    };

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
            sharedLayers: [],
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

describe('OUTPUT_LAYOUT_VERSION', () => {
    /* A change to the SVG the writer draws must bump the version, or earlier builds count as up
     * to date and keep the old drawing: on 2026-12-10 Super Mario 64's maps kept their black
     * backdrop after MAP-08. On a deliberate change, bump the version and record the new hash. */
    it('moves with the SVG the writer draws', () => {
        const drawing = FloorplanDrawingSchema.parse({
            width: 10,
            height: 20,
            background: '#0f1720',
            layers: [
                { fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] },
                {
                    stroke: '#445566',
                    strokeWidth: 2,
                    strokeOpacity: 0.5,
                    lineCap: 'round',
                    paths: ['M0 0L5 5'],
                },
            ],
        });
        const svgHash = crypto.createHash('sha256').update(floorplanToSvg(drawing)).digest('hex');
        expect({ version: OUTPUT_LAYOUT_VERSION, svgHash }).toEqual({
            version: 2,
            svgHash: 'aa30089525b282801d25ef5f9bcf06d589fde52496857ea1cc438225e9efee8f',
        });
    });
});
