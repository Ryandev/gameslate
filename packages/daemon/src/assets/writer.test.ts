import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    LocalManifestSchema,
    encodeHeights,
    MissionLabelsFileSchema,
    indexMesh,
    meshProblem,
    type AssetOutputWire,
    type ImagePurpose,
} from '@mabelguide/sdk';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadWebpEncoder, type WebpEncoder } from './webp.js';
import { AssetWriter } from './writer.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-writer-'));
const read = (dir: string, ...p: string[]) => fs.readFileSync(path.join(dir, ...p), 'utf8');

function mesh(vertices: number, magic = 'GS3D'): Uint8Array {
    const out = new Uint8Array(32 + vertices * 36);
    out.set([...magic].map(c => c.charCodeAt(0)));
    const v = new DataView(out.buffer);
    v.setUint32(4, 1, true);
    v.setUint32(8, vertices, true);
    return out;
}

const floorplan: AssetOutputWire = {
    kind: 'floorplan',
    id: 'c.map01',
    drawing: {
        width: 10,
        height: 20,
        background: '#000000',
        layers: [{ fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] }],
    },
};
const landmark = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });
const location = (svg: string): AssetOutputWire => ({
    kind: 'location',
    id: 'c.map01',
    location: {
        name: 'Map 1',
        map: {
            viewBox: [10, 20],
            hysteresisMs: 500,
            layers: [
                {
                    id: 'c.map01',
                    name: 'Map 1',
                    priority: 1,
                    rooms: [],
                    svg,
                    affine: [1, 0, 0, 0, 1, 0],
                    headingOffsetDeg: 0,
                    headingSign: 1,
                    landmarks: ['a', 'b', 'c'].map(landmark),
                },
            ],
        },
    },
});

const sharedFloor = (id: string, svg: string): AssetOutputWire => ({
    kind: 'sharedLayers',
    id: 'world',
    layers: [
        {
            id,
            name: 'World',
            priority: 1,
            rooms: [],
            svg,
            affine: [1, 0, 0, 0, 1, 0],
            headingOffsetDeg: 0,
            headingSign: 1,
            landmarks: ['a', 'b', 'c'].map(landmark),
        },
    ],
});

describe('MAP-507: an asset outputs sharedLayers', () => {
    it('writes them into manifest.json, and keeps them for an up-to-date asset', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        w.write([floorplan, sharedFloor('overworld', 'maps/c.map01.svg')], []);
        const written = w.finish({ complete: true });
        expect(written.sharedLayers?.map(l => l.id)).toEqual(['overworld']);
        expect(
            LocalManifestSchema.parse(JSON.parse(read(dir, 'manifest.json'))).sharedLayers,
        ).toHaveLength(1);

        const again = new AssetWriter(dir, 'game');
        again.keep({
            entries: [],
            locations: [],
            notes: [],
            labels: [],
            sharedLayers: ['overworld'],
        });
        expect(again.finish({ complete: true }).sharedLayers?.map(l => l.id)).toEqual([
            'overworld',
        ]);
    });

    it('drops them at the end of a complete run no asset lists them in', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        w.write([floorplan, sharedFloor('overworld', 'maps/c.map01.svg')], []);
        w.finish({ complete: true });
        const next = new AssetWriter(dir, 'game');
        expect(next.finish({ complete: true }).sharedLayers).toBeUndefined();
    });

    it('fails the asset when a floor draws a floorplan no asset builds', () => {
        const w = new AssetWriter(tmp(), 'game');
        expect(() => w.write([sharedFloor('overworld', 'maps/none.svg')], [])).toThrow(
            /maps\/none\.svg/,
        );
    });
});

describe('MAP-646: a shared floor an asset outputs names a drawing the run built', () => {
    it.each([
        ['a scheme', 'https://host/x.svg'],
        ['a data address', 'data:image/svg+xml,<svg/>'],
        ['a javascript address', 'javascript:alert(1)'],
        ['a file address', 'file:///etc/hosts'],
        ['no scheme, two slashes', '//host/x.svg'],
        ['a leading slash', '/maps/c.map01.svg'],
        ['dot segments', 'maps/../../x.svg'],
        ['dot segments, encoded', 'maps/%2e%2e/x.svg'],
        ['a backslash', 'maps\\c.map01.svg'],
        ['a backslash, encoded', 'maps%5cc.map01.svg'],
        ['two backslashes', '\\\\host\\x.svg'],
    ])('refuses %s, writing nothing of the asset', (_what, svg) => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        expect(() => w.write([floorplan, sharedFloor('overworld', svg)], [])).toThrow(
            /its layers draw .*, which isn't built/,
        );
        expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(false);
    });
});

describe('AssetWriter', () => {
    it('MAP-56: writes a version 2 mesh as the plugin built it', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        w.write([{ kind: 'image', id: 'c', width: 1, height: 1, pixels: 0 }], [new Uint8Array(4)]);
        const v2 = indexMesh(mesh(3));
        w.write([{ kind: 'mesh', id: 'm', data: 0, atlas: 'c' }], [v2]);
        expect(new Uint8Array(fs.readFileSync(path.join(dir, 'meshes', 'm.bin')))).toEqual(v2);
    });

    it('writes SVG from the drawing, an image as PNG, a mesh beside its atlas, and the indexes', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        w.write([{ kind: 'image', id: 'c', width: 1, height: 1, pixels: 0 }], [new Uint8Array(4)]);
        w.write(
            [
                floorplan,
                location('maps/c.map01.svg'),
                { kind: 'nav', id: 'c.map01', graph: { schemaVersion: 1, areas: [], links: [] } },
                { kind: 'mesh', id: 'c.map01', data: 0, atlas: 'c' },
            ],
            [mesh(2)],
        );
        w.finish({ complete: true });
        expect(read(dir, 'maps', 'c.map01.svg')).toContain('<g fill="#112233" fill-rule="evenodd"');
        expect(
            fs
                .readFileSync(path.join(dir, 'atlases', 'c.png'))
                .subarray(1, 4)
                .toString(),
        ).toBe('PNG');
        expect(fs.statSync(path.join(dir, 'meshes', 'c.map01.png')).nlink).toBe(2);
        expect(JSON.parse(read(dir, 'assets-manifest.json'))).toMatchObject({
            meshes: ['c.map01'],
            navs: ['c.map01'],
            sources: ['game'],
        });
        expect(Object.keys(JSON.parse(read(dir, 'manifest.json')).locations as object)).toEqual([
            'c.map01',
        ]);
    });

    const nav = (id: string): AssetOutputWire => ({
        kind: 'nav',
        id,
        graph: { schemaVersion: 1, areas: [], links: [] },
    });

    it('adds to what an earlier run left when cancelled', () => {
        const dir = tmp();
        const first = new AssetWriter(dir, 'game');
        first.write([nav('a')], []);
        first.finish({ complete: true });
        const second = new AssetWriter(dir, 'game');
        second.write([nav('b')], []);
        second.finish({ complete: false });
        expect(JSON.parse(read(dir, 'assets-manifest.json')).navs).toEqual(['a', 'b']);
    });

    /* Review fix: entries were only ever added, so a renamed or dropped asset stayed listed. */
    it('lists exactly what a complete run wrote or kept, dropping the rest', () => {
        const dir = tmp();
        const first = new AssetWriter(dir, 'game');
        const a = first.write([nav('a'), floorplan, location('maps/c.map01.svg')], []);
        first.write([nav('gone')], []);
        first.finish({ complete: true });
        expect(a.index).toEqual({
            entries: [{ list: 'navs', id: 'a' }],
            locations: ['c.map01'],
            notes: [],
            labels: [],
            sharedLayers: [],
        });
        const second = new AssetWriter(dir, 'game');
        second.keep(a.index);
        second.write([nav('b')], []);
        second.finish({ complete: true });
        expect(JSON.parse(read(dir, 'assets-manifest.json')).navs).toEqual(['a', 'b']);
        const locations: Record<string, unknown> = JSON.parse(read(dir, 'manifest.json')).locations;
        expect(Object.keys(locations)).toEqual(['c.map01']);
        const third = new AssetWriter(dir, 'game');
        third.finish({ complete: true });
        expect(JSON.parse(read(dir, 'assets-manifest.json')).navs).toEqual([]);
        expect(JSON.parse(read(dir, 'manifest.json')).locations).toEqual({});
    });

    /* MAP-52: parts are listed as they land, so a run that stops leaves them listed; the next
     * complete run's final write still drops the place of a part that no longer exists. */
    it('MAP-52: a complete run after one that stopped partway drops the places of parts that are gone', () => {
        const dir = tmp();
        const places = (d: string) =>
            Object.keys(JSON.parse(read(d, 'manifest.json')).locations as object);
        const first = new AssetWriter(dir, 'game');
        const a = first.write([floorplan, location('maps/c.map01.svg')], []);
        first.finish({ complete: true });
        expect(places(dir)).toEqual(['c.map01']);
        /* a run that writes another place, then stops without finishing: both are listed */
        const stopped = new AssetWriter(dir, 'game');
        stopped.write(
            [
                { ...floorplan, id: 'c.map02' },
                { ...location('maps/c.map02.svg'), id: 'c.map02' },
            ],
            [],
        );
        expect(places(dir)).toEqual(['c.map01', 'c.map02']);
        /* the next complete run keeps only the part it still lists, and finishes */
        const next = new AssetWriter(dir, 'game');
        next.keep(a.index);
        next.finish({ complete: true });
        expect(places(dir)).toEqual(['c.map01']);
    });

    it.each<[string, AssetOutputWire[], Uint8Array[], RegExp]>([
        [
            'a mesh that is not GS3D',
            [{ kind: 'mesh', id: 'm', data: 0, atlas: 'c' }],
            [mesh(1, 'EVIL')],
            /not GS3D/,
        ],
        [
            'MAP-59: a version 2 mesh cut short',
            [{ kind: 'mesh', id: 'm', data: 0, atlas: 'c' }],
            [indexMesh(mesh(3)).subarray(0, 70)],
            /length doesn't match/,
        ],
        [
            'a mesh whose atlas was never built',
            [{ kind: 'mesh', id: 'm', data: 0, atlas: 'nope' }],
            [mesh(1)],
            /atlas nope/,
        ],
        [
            'an image with the wrong number of bytes',
            [{ kind: 'image', id: 'i', width: 2, height: 2, pixels: 0 }],
            [new Uint8Array(4)],
            /2×2/,
        ],
        [
            'a location naming a floorplan no asset of the run has built (MAP-21)',
            [location('maps/other.svg')],
            [],
            /its layers draw maps\/other.svg, which isn't built/,
        ],
        [
            'output referring to data that was never handed over',
            [{ kind: 'image', id: 'i', width: 1, height: 1, pixels: 3 }],
            [],
            /missing data/,
        ],
    ])('refuses %s, writing nothing of that asset', (_what, outputs, binaries, error) => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        expect(() => w.write([floorplan, ...outputs], binaries)).toThrow(error);
        expect(fs.existsSync(path.join(dir, 'maps', 'c.map01.svg'))).toBe(false);
    });

    describe('a floorplan with heights (#291)', () => {
        const good = encodeHeights({ triangles: [[0, 0, 0, 5, 0, 0, 0, 5, 40]], walls: [] });
        const withHeights = (data: number): AssetOutputWire => ({
            kind: 'floorplan',
            id: 'c.map01',
            drawing: {
                width: 10,
                height: 20,
                layers: [{ fill: '#112233', ground: true, paths: ['M0 0L1 1Z'] }],
                heights: { data, reach: 900 },
            },
        });

        it('MAP-76: writes the heights beside the SVG, and the SVG says the reach and the mark', () => {
            const dir = tmp();
            const written = new AssetWriter(dir, 'game').write([withHeights(0)], [good]);
            expect([...written.files].sort()).toEqual([
                'maps/c.map01.heights.bin',
                'maps/c.map01.svg',
            ]);
            expect([...fs.readFileSync(path.join(dir, 'maps', 'c.map01.heights.bin'))]).toEqual([
                ...good,
            ]);
            expect(read(dir, 'maps', 'c.map01.svg')).toContain('data-heights-reach="900"');
            expect(read(dir, 'maps', 'c.map01.svg')).toContain('<g data-ground="">');
        });

        it('MAP-76: a drawing with none writes no heights file', () => {
            const dir = tmp();
            new AssetWriter(dir, 'game').write([floorplan], []);
            expect(fs.existsSync(path.join(dir, 'maps', 'c.map01.heights.bin'))).toBe(false);
        });

        const damaged: Array<[string, Uint8Array, RegExp]> = [
            ['truncated', good.subarray(0, 30), /heights are length doesn't match/],
            ['another magic', new Uint8Array(good.length), /heights are not heights data/],
            [
                'holding a NaN',
                encodeHeights({ triangles: [[0, 0, 0, 5, NaN, 0, 0, 5, 40]], walls: [] }),
                /isn't finite/,
            ],
            [
                'a wall upside down',
                encodeHeights({ triangles: [], walls: [[0, 0, 1, 1, 9, 2]] }),
                /bottom is above its top/,
            ],
        ];
        it.each(damaged)(
            'MAP-73: refuses heights that are %s, writing nothing',
            (_w, bytes, error) => {
                const dir = tmp();
                expect(() => new AssetWriter(dir, 'game').write([withHeights(0)], [bytes])).toThrow(
                    error,
                );
                expect(fs.existsSync(path.join(dir, 'maps', 'c.map01.svg'))).toBe(false);
                expect(fs.existsSync(path.join(dir, 'maps', 'c.map01.heights.bin'))).toBe(false);
            },
        );

        it('MAP-73: refuses heights naming data that was never handed over', () => {
            const dir = tmp();
            expect(() => new AssetWriter(dir, 'game').write([withHeights(4)], [good])).toThrow(
                /missing data/,
            );
        });
    });

    /* the text as the plugin wrote it: an object's number-like keys keep their order */
    it('writes notes to notes/<id>.json exactly as given, outside the indexes', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        const json = '{\n "chests": {\n  "10": 1,\n  "3": 2\n }\n}\n';
        const written = w.write([{ kind: 'notes', id: 'check-notes', json }], []);
        expect(written).toEqual({
            files: ['notes/check-notes.json'],
            index: {
                entries: [],
                locations: [],
                notes: ['check-notes'],
                labels: [],
                sharedLayers: [],
            },
        });
        expect(read(dir, 'notes', 'check-notes.json')).toBe(json);
    });

    it('deletes notes no asset built or kept, on a complete run only', () => {
        const dir = tmp();
        const first = new AssetWriter(dir, 'game');
        const json = '{}';
        const a = first.write([{ kind: 'notes', id: 'a', json }], []);
        first.write([{ kind: 'notes', id: 'b', json }], []);
        first.write([{ kind: 'notes', id: 'c', json }], []);
        first.finish({ complete: true });
        const cancelled = new AssetWriter(dir, 'game');
        cancelled.finish({ complete: false });
        expect(fs.readdirSync(path.join(dir, 'notes')).sort()).toEqual([
            'a.json',
            'b.json',
            'c.json',
        ]);
        const next = new AssetWriter(dir, 'game');
        next.keep(a.index);
        next.write([{ kind: 'notes', id: 'b', json }], []);
        next.finish({ complete: true });
        expect(fs.readdirSync(path.join(dir, 'notes')).sort()).toEqual(['a.json', 'b.json']);
    });

    it('writes mission labels to labels/<id>.json as a labels file, outside the indexes', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        const missions = { 'peak.1': 'Lantern Peak Climb' };
        const written = w.write([{ kind: 'labels', id: 'stars', missions }], []);
        expect(written).toEqual({
            files: ['labels/stars.json'],
            index: { entries: [], locations: [], notes: [], labels: ['stars'], sharedLayers: [] },
        });
        expect(
            MissionLabelsFileSchema.parse(JSON.parse(read(dir, 'labels', 'stars.json'))),
        ).toEqual({ schemaVersion: 1, missions });
    });

    /* a labels file left from an asset the plugin no longer builds would put old titles up */
    it('deletes labels no asset built or kept, on a complete run only', () => {
        const dir = tmp();
        const labels = (id: string): AssetOutputWire => ({ kind: 'labels', id, missions: {} });
        const first = new AssetWriter(dir, 'game');
        const a = first.write([labels('a')], []);
        first.write([labels('b')], []);
        first.finish({ complete: true });
        new AssetWriter(dir, 'game').finish({ complete: false });
        expect(fs.readdirSync(path.join(dir, 'labels')).sort()).toEqual(['a.json', 'b.json']);
        const next = new AssetWriter(dir, 'game');
        next.keep(a.index);
        next.finish({ complete: true });
        expect(fs.readdirSync(path.join(dir, 'labels'))).toEqual(['a.json']);
    });

    /* backlog 23: locations went in the order builder threads finished, so reruns reordered them */
    it('writes locations by id, whatever order their assets finished in', () => {
        const place = (id: string): AssetOutputWire => ({
            kind: 'location',
            id,
            location: { name: id },
        });
        const manifestAfter = (order: string[]) => {
            const dir = tmp();
            const w = new AssetWriter(dir, 'game');
            for (const id of order) w.write([place(id)], []);
            w.finish({ complete: true });
            return read(dir, 'manifest.json');
        };
        const forwards = manifestAfter(['a.map01', 'b.map02', 'c.map03']);
        expect(manifestAfter(['c.map03', 'a.map01', 'b.map02'])).toBe(forwards);
        expect(Object.keys(LocalManifestSchema.parse(JSON.parse(forwards)).locations)).toEqual([
            'a.map01',
            'b.map02',
            'c.map03',
        ]);
    });

    /* contract 4: parsing would drop the retired pin fields, and the pins would read unopened */
    it('keeps no location of a manifest whose pins carry retired fields, even on a cancelled run', () => {
        const dir = tmp();
        const pins = { layers: [{ landmarks: [{ id: 'c', gsFlag: { index: 0, mask: 1 } }] }] };
        fs.writeFileSync(
            path.join(dir, 'manifest.json'),
            JSON.stringify({ schemaVersion: 1, locations: { old: { name: 'Old', map: pins } } }),
        );
        const w = new AssetWriter(dir, 'game');
        w.write([{ kind: 'location', id: 'new', location: { name: 'New' } }], []);
        expect(w.finish({ complete: false })).toEqual({
            schemaVersion: 1,
            locations: { new: { name: 'New' } },
        });
    });

    it('checks GS3D length against the vertex count', () => {
        expect(meshProblem(mesh(3))).toBeNull();
        expect(meshProblem(mesh(3).subarray(0, 50))).toMatch(/vertices/);
    });

    /* Regression: only the opaque count was read, so a mesh with translucent geometry (Zelda's
     * water) was refused. */
    it('counts the translucent vertices after the opaque ones', () => {
        const withWater = new Uint8Array(32 + 5 * 36);
        withWater.set([...'GS3D'].map(c => c.charCodeAt(0)));
        const v = new DataView(withWater.buffer);
        v.setUint32(4, 1, true);
        v.setUint32(8, 3, true);
        v.setUint32(12, 2, true);
        expect(meshProblem(withWater)).toBeNull();
        expect(meshProblem(withWater.subarray(0, 32 + 3 * 36))).toMatch(/vertices/);
    });
});

describe('AssetWriter images by purpose and format', () => {
    let webp: WebpEncoder;
    beforeAll(async () => {
        webp = await loadWebpEncoder();
    });
    const pixels = () => [Uint8Array.from({ length: 16 }, (_, i) => i * 16)];
    const image = (id: string, purpose: ImagePurpose, quality: number | null): AssetOutputWire => ({
        kind: 'image',
        id,
        width: 2,
        height: 2,
        pixels: 0,
        purpose,
        encoding:
            quality === null ? { format: 'webp', lossless: true } : { format: 'webp', quality },
    });
    const isWebp = (file: string) => {
        const b = fs.readFileSync(file);
        return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP';
    };

    it('puts each purpose in its folder, encodes WebP, and records the extension', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game', webp);
        w.write([image('room', 'map', null)], pixels());
        w.write([image('sword', 'icon', null)], pixels());
        w.write([image('deku', 'actor', 88)], pixels());
        w.write(
            [
                image('room3d', 'atlas', 88),
                { kind: 'mesh', id: 'room3d', data: 1, atlas: 'room3d' },
            ],
            [...pixels(), mesh(0)],
        );
        w.finish({ complete: true });
        for (const f of [
            'maps/room',
            'icons/sword',
            'actors/deku',
            'atlases/room3d',
            'meshes/room3d',
        ]) {
            expect(isWebp(path.join(dir, `${f}.webp`)), f).toBe(true);
        }
        expect(JSON.parse(read(dir, 'assets-manifest.json')).imageExt).toBe('webp');
    });

    it('returns the files each asset lives in, for its up-to-date stamp', () => {
        const w = new AssetWriter(tmp(), 'game', webp);
        expect(
            w.write(
                [{ kind: 'mesh', id: 'm', data: 1, atlas: 'a' }, image('a', 'atlas', null)],
                [...pixels(), mesh(0)],
            ).files,
        ).toEqual(['assets-manifest.json', 'atlases/a.webp', 'meshes/m.bin', 'meshes/m.webp']);
        /* a listed image needs the index too: a lost index must rebuild it */
        expect(w.write([image('sword', 'icon', null)], pixels()).files).toEqual([
            'assets-manifest.json',
            'icons/sword.webp',
        ]);
    });

    /* Review fixes: these three failed (or half-wrote) before. */
    it("links a mesh to a WebP atlas an earlier asset built, in the game's format", () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game', webp);
        w.write([image('c', 'atlas', 88)], pixels());
        expect(
            w.write([{ kind: 'mesh', id: 'm', data: 0, atlas: 'c' }], [mesh(0)]).files,
        ).toContain('meshes/m.webp');
        expect(isWebp(path.join(dir, 'meshes', 'm.webp'))).toBe(true);
    });

    it('writes the atlas before the mesh that links to it, and refuses a non-atlas image', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game', webp);
        const meshOf = (atlas: string): AssetOutputWire => ({
            kind: 'mesh',
            id: atlas,
            data: 1,
            atlas,
        });
        expect(() =>
            w.write([meshOf('a'), image('a', 'atlas', null)], [...pixels(), mesh(0)]),
        ).not.toThrow();
        expect(() =>
            w.write([meshOf('i'), image('i', 'icon', null)], [...pixels(), mesh(0)]),
        ).toThrow(/an icon image/);
        expect(fs.existsSync(path.join(dir, 'meshes', 'i.bin'))).toBe(false);
    });

    it("doesn't let an asset that failed set the game's image format", () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game', webp);
        const broken: AssetOutputWire = { kind: 'mesh', id: 'm', data: 1, atlas: 'x' };
        expect(() =>
            w.write([image('x', 'atlas', null), broken], [...pixels(), mesh(0, 'NOPE')]),
        ).toThrow();
        const png = { kind: 'image', id: 'p', width: 2, height: 2, pixels: 0 } as const;
        expect(() => w.write([png], pixels())).not.toThrow();
        w.finish({ complete: true });
        expect(JSON.parse(read(dir, 'assets-manifest.json')).imageExt).toBe('png');
    });

    it("refuses to mix formats in one run, and takes an earlier run's format from the new code (MAP-117)", () => {
        const dir = tmp();
        const png = { kind: 'image', id: 'a', width: 2, height: 2, pixels: 0 } as const;
        const lossless = { ...png, id: 'b', encoding: { format: 'webp', lossless: true } } as const;
        const first = new AssetWriter(dir, 'game', webp);
        first.write([png], pixels());
        expect(() => first.write([lossless], pixels())).toThrow(/this game's images are png/);
        first.finish({ complete: true });
        /* a later run is the new code's: the earlier run's PNG no longer binds it */
        const later = new AssetWriter(dir, 'game', webp);
        later.write([lossless], pixels());
        later.finish({ complete: true });
        expect(JSON.parse(read(dir, 'assets-manifest.json')).imageExt).toBe('webp');
        expect(() => later.write([png], pixels())).toThrow(/this game's images are webp/);
    });

    /* Regression: the index was rewritten with only meshes and navs, and imageExt png, which
     * dropped the lists the web app reads and pointed it at files that don't exist. An index
     * without imageExt but with images means WebP (the web app's default), now written out. */
    it("keeps an earlier index's lists (the retired Python renderer's) and its implied WebP while incomplete", () => {
        const dir = tmp();
        const python = { icons: ['sword'], actors: ['deku'], maps: ['room'], meshes: ['room'] };
        fs.writeFileSync(path.join(dir, 'assets-manifest.json'), JSON.stringify(python));
        const idle = new AssetWriter(dir, 'game', webp);
        idle.finish({ complete: false });
        expect(JSON.parse(read(dir, 'assets-manifest.json'))).toEqual({
            ...python,
            navs: [],
            sources: ['game'],
            imageExt: 'webp',
        });

        const png = {
            kind: 'image',
            id: 'a',
            width: 2,
            height: 2,
            pixels: 0,
            purpose: 'icon',
        } as const;
        const w = new AssetWriter(dir, 'game', webp);
        w.write([{ ...png, id: 'shield', encoding: { format: 'webp', lossless: true } }], pixels());
        w.finish({ complete: false });
        const index = JSON.parse(read(dir, 'assets-manifest.json'));
        expect(index).toMatchObject({ ...python, icons: ['shield', 'sword'], imageExt: 'webp' });
    });

    it('refuses WebP without an encoder', () => {
        const w = new AssetWriter(tmp(), 'game');
        const img = {
            kind: 'image',
            id: 'a',
            width: 2,
            height: 2,
            pixels: 0,
            encoding: { format: 'webp', quality: 80 },
        } as const;
        expect(() => w.write([img], pixels())).toThrow(/no WebP encoder/);
    });

    /* which atlases a mesh must wait for (job.ts holds the asset until they're written) */
    describe('missingAtlases', () => {
        const meshOn = (atlas: string): AssetOutputWire => ({
            kind: 'mesh',
            id: 'm',
            data: 0,
            atlas,
        });
        const atlasImage: AssetOutputWire = {
            kind: 'image',
            id: 'c',
            width: 1,
            height: 1,
            pixels: 1,
        };

        it('none for an atlas in the same asset', () => {
            expect(
                new AssetWriter(tmp(), 'game').missingAtlases([meshOn('c'), atlasImage]),
            ).toEqual([]);
        });

        it('the atlas when nothing wrote it, even with a file left on disk by an earlier run', () => {
            const dir = tmp();
            const w = new AssetWriter(dir, 'game');
            expect(w.missingAtlases([meshOn('c')])).toEqual(['c']);
            /* that file's asset may be rebuilding, or have failed: it can't be trusted */
            fs.writeFileSync(path.join(dir, 'atlases', 'c.png'), 'old');
            expect(w.missingAtlases([meshOn('c')])).toEqual(['c']);
            expect(() => w.write([meshOn('c')], [mesh(0)])).toThrow(/its atlas c isn't built/);
        });

        it('none for an atlas an up-to-date asset keeps', () => {
            const dir = tmp();
            fs.mkdirSync(path.join(dir, 'atlases'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'atlases', 'c.png'), 'kept');
            const w = new AssetWriter(dir, 'game');
            w.keepFiles(['atlases/c.png', 'meshes/x.bin']);
            expect(w.missingAtlases([meshOn('c')])).toEqual([]);
        });

        /* review fix: with the index lost, meshes looked for c.png beside a kept c.webp */
        it("takes the game's format from a kept atlas when the index is gone", () => {
            const dir = tmp();
            fs.mkdirSync(path.join(dir, 'atlases'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'atlases', 'c.webp'), 'kept');
            const w = new AssetWriter(dir, 'game', webp);
            w.keepFiles(['atlases/c.webp']);
            expect(w.missingAtlases([meshOn('c')])).toEqual([]);
            expect(w.write([meshOn('c')], [mesh(0)]).files).toContain('meshes/m.webp');
        });

        it('none once the same writer wrote the atlas, in WebP too', () => {
            const w = new AssetWriter(tmp(), 'game', webp);
            w.write([image('c', 'atlas', 88)], pixels());
            expect(w.missingAtlases([meshOn('c')])).toEqual([]);
            expect(w.missingAtlases([meshOn('d')])).toEqual(['d']);
        });
    });

    /* MAP-21: which floorplans a layer must wait for, on the terms an atlas is waited for */
    describe('missingFloorplans', () => {
        const castle: AssetOutputWire = { ...floorplan, id: 'castle' };

        it('none for a floorplan in the same asset', () => {
            const w = new AssetWriter(tmp(), 'game');
            expect(w.missingFloorplans([location('maps/castle.svg'), castle])).toEqual([]);
        });

        it('the floorplan when nothing wrote it, even with a file left on disk by an earlier run', () => {
            const dir = tmp();
            const w = new AssetWriter(dir, 'game');
            fs.writeFileSync(path.join(dir, 'maps', 'castle.svg'), 'old');
            expect(w.missingFloorplans([location('maps/castle.svg')])).toEqual(['maps/castle.svg']);
        });

        it('none once another asset wrote it, or an up-to-date asset keeps it', () => {
            const built = new AssetWriter(tmp(), 'game');
            built.write([castle], []);
            expect(built.missingFloorplans([location('maps/castle.svg')])).toEqual([]);
            expect(built.write([location('maps/castle.svg')], []).files).toEqual(['manifest.json']);
            const kept = new AssetWriter(tmp(), 'game');
            kept.keepFiles(['maps/castle.svg', 'atlases/castle.png']);
            expect(kept.missingFloorplans([location('maps/castle.svg')])).toEqual([]);
            expect(kept.missingFloorplans([location('maps/keep.svg')])).toEqual(['maps/keep.svg']);
        });
    });
});

/* Regression: manifest.json was rewritten in place on every run, so the daemon reading it during
 * a run that changed nothing could cache a torn read until the next rebuild. */
describe('AssetWriter index files', () => {
    afterEach(() => vi.restoreAllMocks());

    it('are written whole: to a temporary file, then renamed over the old one', () => {
        const dir = tmp();
        const w = new AssetWriter(dir, 'game');
        w.write([floorplan, location('maps/c.map01.svg')], []);
        const written: string[] = [];
        const write = fs.writeFileSync;
        vi.spyOn(fs, 'writeFileSync').mockImplementation((file, ...rest) => {
            written.push(String(file));
            write(file, ...rest);
        });
        w.finish({ complete: true });
        for (const name of ['manifest.json', 'assets-manifest.json'])
            expect(written).not.toContain(path.join(dir, name));
        expect(JSON.parse(read(dir, 'manifest.json')).locations).toHaveProperty('c.map01');
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.tmp'))).toEqual([]);
    });
});
