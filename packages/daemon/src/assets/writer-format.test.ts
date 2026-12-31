import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AssetOutputWire } from '@mabelguide/sdk';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadWebpEncoder, type WebpEncoder } from './webp.js';
import { AssetWriter } from './writer.js';

/* The index never names files its extension cannot reach (MAP-117, MAP-118, #461). */

let webp: WebpEncoder;
beforeAll(async () => {
    webp = await loadWebpEncoder();
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-writer-format-'));
const index = (dir: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(dir, 'assets-manifest.json'), 'utf8'));
const pixels = () => [Uint8Array.of(1, 2, 3, 255)];
const icon = (id: string, format: 'png' | 'webp'): AssetOutputWire => ({
    kind: 'image',
    id,
    width: 1,
    height: 1,
    pixels: 0,
    purpose: 'icon',
    ...(format === 'webp' ? { encoding: { format: 'webp', lossless: true } } : {}),
});
const atlas = (id: string, format: 'png' | 'webp' = 'png'): AssetOutputWire => ({
    kind: 'image',
    id,
    width: 1,
    height: 1,
    pixels: 0,
    ...(format === 'webp' ? { encoding: { format: 'webp', lossless: true } } : {}),
});
const GS3D_EMPTY = Uint8Array.from([71, 83, 51, 68, 1, ...new Array<number>(27).fill(0)]);
const mesh = (id: string, data = 0): AssetOutputWire => ({ kind: 'mesh', id, data, atlas: 'c' });
const none = { entries: [], locations: [], notes: [], labels: [], sharedLayers: [] };
/* These tests read the index after each part, so each part comes a second after the last: the
 * lists are written once a second at most (ASSETS-71), which would hold the later parts back. */
const everyPart = () => {
    let ms = 0;
    return () => (ms += 1000);
};

/* a folder an earlier run built in PNG: icon "old", atlas "c" and a mesh linking it */
function earlierPng(): string {
    const dir = tmp();
    const w = new AssetWriter(dir, 'g', webp, everyPart());
    w.write([icon('old', 'png')], pixels());
    w.write([atlas('c'), mesh('m', 1)], [pixels()[0]!, GS3D_EMPTY]);
    w.finish({ complete: true });
    expect(index(dir)).toMatchObject({ imageExt: 'png', icons: ['old'], meshes: ['m'] });
    return dir;
}

describe('the index of a run that changes the picture format', () => {
    it("MAP-118: does not carry an earlier index's lists into one in the other format", () => {
        const dir = earlierPng();
        const w = new AssetWriter(dir, 'g', webp, everyPart());
        /* the index is written as each part lands, before finish */
        w.write([icon('new', 'webp')], pixels());
        expect(index(dir)).toMatchObject({ imageExt: 'webp', icons: ['new'], meshes: [] });
    });

    it('MAP-118: carries it on while this run has written no picture or the same format', () => {
        const dir = earlierPng();
        const w = new AssetWriter(dir, 'g', webp, everyPart());
        w.write([{ kind: 'nav', id: 'n', graph: { schemaVersion: 1, areas: [], links: [] } }], []);
        expect(index(dir)).toMatchObject({ imageExt: 'png', icons: ['old'], meshes: ['m'] });
        w.write([icon('new', 'png')], pixels());
        expect(index(dir)).toMatchObject({ imageExt: 'png', icons: ['new', 'old'] });
    });

    it('MAP-118: leaves out a kept part whose files are in the other format', () => {
        const dir = earlierPng();
        const w = new AssetWriter(dir, 'g', webp, everyPart());
        const entries = (id: string) => [{ list: 'icons' as const, id }];
        w.keep({ ...none, entries: entries('kept-png') }, 'png');
        w.keep({ ...none, entries: entries('kept-webp') }, 'webp');
        w.write([icon('new', 'webp')], pixels());
        /* a redo that failed or was cut short is this: its old files are PNG */
        w.finish({ complete: true });
        expect(index(dir)).toMatchObject({ imageExt: 'webp', icons: ['kept-webp', 'new'] });
    });

    it('MAP-118: lists no mesh built against the old format once a picture sets the new one', () => {
        const dir = earlierPng();
        const w = new AssetWriter(dir, 'g', webp, everyPart());
        /* the mesh's part comes before any picture: it links the kept PNG atlas */
        w.keepFiles(['atlases/c.png']);
        w.write([mesh('m')], [GS3D_EMPTY]);
        expect(fs.existsSync(path.join(dir, 'meshes', 'm.png'))).toBe(true);
        expect(index(dir)).toMatchObject({ imageExt: 'png', meshes: ['m'] });
        w.write([icon('new', 'webp')], pixels());
        w.finish({ complete: true });
        expect(index(dir)).toMatchObject({ imageExt: 'webp', icons: ['new'], meshes: [] });
        /* built again against the new atlas, it is listed */
        w.write([atlas('c', 'webp')], pixels());
        w.write([mesh('m')], [GS3D_EMPTY]);
        expect(fs.existsSync(path.join(dir, 'meshes', 'm.webp'))).toBe(true);
        expect(index(dir)).toMatchObject({ imageExt: 'webp', meshes: ['m'] });
    });

    it('MAP-117: still refuses to mix formats within one run', () => {
        const w = new AssetWriter(tmp(), 'g', webp);
        w.write([icon('a', 'png')], pixels());
        expect(() => w.write([icon('b', 'webp')], pixels())).toThrow(/images are png/);
    });
});
