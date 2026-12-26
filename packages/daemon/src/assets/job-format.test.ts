import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { AssetOutputWire } from '@gameslate/sdk';
import { loadQuickJs } from '@gameslate/sdk/host';
import { beforeAll, describe, expect, it } from 'vitest';
import { builtEvent } from './job-format.js';
import { runAssetJob, type JobEvent } from './job.js';
import { loadWebpEncoder, type WebpEncoder } from './webp.js';

/* A plugin that changed its pictures' format: parts kept in the old one are built again, and a
 * redo that fails or is cut short never leaves the index naming old files (MAP-118, #461). */

let quickJs: QuickJSWASMModule;
let webp: WebpEncoder;
beforeAll(async () => {
    quickJs = await loadQuickJs();
    webp = await loadWebpEncoder();
});

type Built = { outputs: AssetOutputWire[]; binaries: Uint8Array[] };
const GS3D_EMPTY = Uint8Array.from([71, 83, 51, 68, 1, ...new Array<number>(27).fill(0)]);
const format = (f: 'png' | 'webp'): Pick<AssetOutputWire & { kind: 'image' }, 'encoding'> =>
    f === 'webp' ? { encoding: { format: 'webp', quality: 80 } } : {};
const icon = (id: string, f: 'png' | 'webp'): Built => ({
    outputs: [{ kind: 'image', id, width: 1, height: 1, pixels: 0, purpose: 'icon', ...format(f) }],
    binaries: [Uint8Array.of(1, 2, 3, 255)],
});
const atlas = (id: string, f: 'png' | 'webp'): Built => ({
    outputs: [{ kind: 'image', id, width: 1, height: 1, pixels: 0, ...format(f) }],
    binaries: [Uint8Array.of(1, 2, 3, 255)],
});
const mesh = (id: string): Built => ({
    outputs: [{ kind: 'mesh', id, data: 0, atlas: 'c' }],
    binaries: [GS3D_EMPTY],
});

const GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: __IDS__.map(id => ({ id, label: id })), notes: [] }),
    buildAsset: () => '[]',
};`;

/* one builder, so parts build in the order listed; the plan is what each builds this run */
async function run(
    dir: string,
    plan: Record<string, Built | 'fails'>,
    opts: { cancelAfterStarts?: number } = {},
) {
    const ids = Object.keys(plan);
    const input = path.join(dir, 'input.bin');
    fs.writeFileSync(input, Uint8Array.of(42));
    const events: JobEvent[] = [];
    const spawn = () => ({
        build: (id: string): Promise<Built> => {
            const built = plan[id];
            if (built === undefined || built === 'fails')
                return Promise.reject(new Error('malformed'));
            return Promise.resolve(built);
        },
        isAlive: () => true,
        close: () => undefined,
    });
    const out = path.join(dir, 'out');
    const result = await runAssetJob(
        quickJs,
        {
            coreVersion: 'test',
            pluginId: 'p',
            assetCode: { pluginId: 'p', name: 'P', version: '1.0.0', sha256: 'c'.repeat(64) },
            pinCategories: [],
            gameId: 'g',
            code: GUEST.replace('__IDS__', JSON.stringify(ids)),
            inputs: [input],
            pick: 'files',
            outDir: out,
        },
        {
            onEvent: e => events.push(e),
            isCancelled: () =>
                events.filter(e => e.kind === 'started').length >= (opts.cancelAfterStarts ?? 1e9),
            log: () => {},
        },
        { webp, parallel: { count: 1, spawn } },
    );
    const index = JSON.parse(fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8'));
    return { result, out, index, events };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-job-format-'));
const exists = (out: string, ...p: string[]) => fs.existsSync(path.join(out, ...p));

/* "a" built as PNG, then "b" made stale (its file gone), so the next run builds b and keeps a */
async function pngThenStaleB() {
    const dir = tmp();
    const first = await run(dir, { a: icon('a', 'png'), b: icon('b', 'png') });
    fs.rmSync(path.join(first.out, 'icons', 'b.png'));
    return dir;
}

describe('a redo of a part kept in the old picture format', () => {
    it('MAP-118: a failed redo leaves the index without the part, and still counts it kept', async () => {
        const dir = await pngThenStaleB();
        const { result, index, out } = await run(dir, { a: 'fails', b: icon('b', 'webp') });
        expect(index).toMatchObject({ imageExt: 'webp', icons: ['b'] });
        expect(exists(out, 'icons', 'a.png')).toBe(true);
        expect(result).toMatchObject({ built: 1, upToDate: 1, failed: 1 });
    });

    it('MAP-118: a redo cut short by a cancel leaves the index without the part', async () => {
        const dir = await pngThenStaleB();
        const { result, index } = await run(
            dir,
            { a: icon('a', 'webp'), b: icon('b', 'webp') },
            { cancelAfterStarts: 1 },
        );
        expect(result).toMatchObject({ cancelled: true, built: 1, upToDate: 1, failed: 0 });
        expect(index).toMatchObject({ imageExt: 'webp', icons: ['b'] });
    });

    it('MAP-118: a redo that succeeds is listed, and no longer counted kept', async () => {
        const dir = await pngThenStaleB();
        const { result, index } = await run(dir, { a: icon('a', 'webp'), b: icon('b', 'webp') });
        expect(result).toMatchObject({ built: 2, upToDate: 0, failed: 0 });
        expect(index).toMatchObject({ imageExt: 'webp', icons: ['a', 'b'] });
    });
});

describe('a mesh part ordered before the picture that sets the format', () => {
    /* PNG: the mesh "m" (listed first), a icon "d" and the atlas "c" it links; then the mesh and
     * the icon are made stale, so the new code builds the mesh against the kept PNG atlas, and
     * then the icon, in WebP, which decides the game's format */
    async function pngWithStaleMesh() {
        const dir = tmp();
        const first = await run(dir, {
            m: mesh('m'),
            'icon.d': icon('d', 'png'),
            'atlas.c': atlas('c', 'png'),
        });
        fs.rmSync(path.join(first.out, 'meshes', 'm.bin'));
        fs.rmSync(path.join(first.out, 'icons', 'd.png'));
        return dir;
    }

    it('MAP-118: is built again against the new atlas, so no mesh keeps the old extension', async () => {
        const dir = await pngWithStaleMesh();
        const { result, index, out } = await run(dir, {
            m: mesh('m'),
            'icon.d': icon('d', 'webp'),
            'atlas.c': atlas('c', 'webp'),
        });
        expect(result).toMatchObject({ built: 3, upToDate: 0, failed: 0 });
        expect(index).toMatchObject({ imageExt: 'webp', meshes: ['m'], icons: ['d'] });
        expect(exists(out, 'meshes', 'm.webp')).toBe(true);
    });

    it('MAP-118: when the atlas redo fails, the mesh is not listed against the wrong extension', async () => {
        const dir = await pngWithStaleMesh();
        const { result, index } = await run(dir, {
            m: mesh('m'),
            'icon.d': icon('d', 'webp'),
            'atlas.c': 'fails',
        });
        expect(result.failed).toBeGreaterThan(0);
        expect(index).toMatchObject({ imageExt: 'webp', meshes: [], icons: ['d'] });
    });
});

describe('the log line of a failed build', () => {
    async function logOf(f: () => Promise<unknown>): Promise<string> {
        const lines: string[] = [];
        const was = createDebug.log;
        const enabled = createDebug.disable();
        createDebug.enable('gameslate:assets');
        createDebug.log = (...args: unknown[]) => lines.push(args.join(' '));
        try {
            await f();
        } finally {
            createDebug.log = was;
            createDebug.disable();
            createDebug.enable(enabled);
        }
        return lines.join('\n');
    }

    it('MAP-119: says the maps shown are the earlier ones only when it built none over earlier maps', async () => {
        const first = await logOf(() => run(tmp(), { a: 'fails', b: 'fails' }));
        expect(first).toContain('build of g failed: a: malformed (and 1 more)');
        expect(first).not.toContain('earlier ones');

        const dir = tmp();
        const built = await run(dir, { a: icon('a', 'png'), b: icon('b', 'png') });
        fs.rmSync(path.join(built.out, 'icons', 'a.png'));
        fs.rmSync(path.join(built.out, 'icons', 'b.png'));
        const again = await logOf(() => run(dir, { a: 'fails', b: 'fails' }));
        expect(again).toContain('the maps shown are the earlier ones');

        fs.rmSync(path.join(built.out, 'icons', 'a.png'), { force: true });
        const partly = tmp();
        const pb = await run(partly, { a: icon('a', 'png'), b: icon('b', 'png') });
        fs.rmSync(path.join(pb.out, 'icons', 'a.png'));
        fs.rmSync(path.join(pb.out, 'icons', 'b.png'));
        const some = await logOf(() => run(partly, { a: icon('a', 'png'), b: 'fails' }));
        expect(some).toContain('build of g failed: b: malformed');
        expect(some).not.toContain('earlier ones');
    });
});

describe('the built event of a stored part', () => {
    it('MAP-140: names the places written and how many other things it listed', () => {
        expect(
            builtEvent({ id: 'icons', label: 'Icons' }, 2, 5, {
                locations: ['a'],
                entries: [1, 2, 3],
            }),
        ).toEqual({
            kind: 'built',
            id: 'icons',
            label: 'Icons',
            done: 2,
            total: 5,
            locations: ['a'],
            entries: 3,
        });
    });
});
