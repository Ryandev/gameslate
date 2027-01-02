import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { runAssetJob, type JobEvent } from './job.js';
import { readRunTimes } from './run-times.js';

/* What a finished run keeps of its own waiting (MAP-653 to MAP-655). */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const ASSET_CODE = { pluginId: 'p', name: 'P', version: '1.0.0', sha256: 'c'.repeat(64) };

/* three parts, each building the map of the place it names; `bad` throws */
const PLACES = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ['m1', 'm2', 'm3'].map(id => ({ id, label: id.toUpperCase(), locations: [id] })),
        notes: [],
    }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
        }] } } },
    ]),
};`;

async function build(opts: {
    dir?: string;
    firstLocation?: string | null;
    cancelAfter?: number;
    onPlace?: (enter: (place: string | null) => void) => void;
    timesNow?: () => number;
    builders?: number;
}) {
    const dir = opts.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gs-times-'));
    const input = path.join(dir, 'input.bin');
    fs.writeFileSync(input, Uint8Array.from([42, 1, 2]));
    const out = path.join(dir, 'out');
    const events: JobEvent[] = [];
    await runAssetJob(
        quickJs,
        {
            coreVersion: 'test',
            pluginId: 'p',
            assetCode: ASSET_CODE,
            gameId: 'g',
            code: PLACES,
            pinCategories: [],
            inputs: [input],
            pick: 'files',
            outDir: out,
            firstLocation: opts.firstLocation,
            timesNow: opts.timesNow,
        },
        {
            onEvent: event => events.push(event),
            isCancelled: () =>
                events.filter(event => event.kind === 'built').length >
                (opts.cancelAfter ?? Infinity),
            log: () => {},
            watchPlace: move => opts.onPlace?.(move),
        },
    );
    return { out, dir, events };
}

/* a clock that reads 0, 100, 200 … on each ask */
const steppingClock = () => {
    let ms = -100;
    return () => (ms += 100);
};

describe('the times a finished run keeps', () => {
    it("MAP-653: a run keeps when it began, how long its first place and the player's own took, and how many builders worked", async () => {
        const { out } = await build({ firstLocation: 'm2', timesNow: steppingClock() });
        const times = readRunTimes(out);
        /* started at the first read (0): m2 lands at the second read (100) */
        expect(times).toMatchObject({
            schemaVersion: 1,
            firstPlaceAfterMs: 100,
            ownPlaceAfterMs: 100,
            builders: 1,
        });
        expect(Number.isNaN(Date.parse(times?.began ?? ''))).toBe(false);
    });

    it("MAP-653: the player's own place is empty when no game was running, and the first place still counts", async () => {
        const { out } = await build({ firstLocation: null, timesNow: steppingClock() });
        expect(readRunTimes(out)).toMatchObject({
            firstPlaceAfterMs: 100,
            ownPlaceAfterMs: null,
        });
    });

    it('MAP-653: a cancelled run keeps its times too, and the next run replaces them', async () => {
        const first = await build({
            firstLocation: 'm3',
            cancelAfter: 1,
            timesNow: steppingClock(),
        });
        expect(readRunTimes(first.out)).toMatchObject({
            firstPlaceAfterMs: 100,
            ownPlaceAfterMs: 100,
        });
        /* m3 was kept by the cancelled run, so this run lands m1 and m2 but not the player's place */
        const second = await build({
            dir: first.dir,
            firstLocation: 'm3',
            timesNow: steppingClock(),
        });
        expect(readRunTimes(second.out)).toMatchObject({
            firstPlaceAfterMs: 100,
            ownPlaceAfterMs: null,
        });
    });

    it('MAP-655: a place the player entered while the run went on counts when its part lands', async () => {
        let enter: (place: string | null) => void = () => {};
        const { out } = await build({
            firstLocation: null,
            timesNow: steppingClock(),
            onPlace: move => {
                enter = move;
                /* told before the first part is taken, as the daemon tells a place entered at once */
                enter('m3');
            },
        });
        expect(readRunTimes(out)).toMatchObject({ firstPlaceAfterMs: 100, ownPlaceAfterMs: 100 });
    });

    it('MAP-655: a place an earlier run stored and this one kept lands nothing here', async () => {
        const first = await build({ firstLocation: null });
        const second = await build({
            dir: first.dir,
            firstLocation: 'm2',
            timesNow: steppingClock(),
        });
        expect(readRunTimes(second.out)).toMatchObject({
            firstPlaceAfterMs: null,
            ownPlaceAfterMs: null,
        });
    });

    it('MAP-654: the build record keeps exactly the keys an older Mabel reads', async () => {
        const { out } = await build({ firstLocation: 'm1' });
        const record: unknown = JSON.parse(
            fs.readFileSync(path.join(out, '.last-build.json'), 'utf8'),
        );
        expect(Object.keys(record as object).sort()).toEqual([
            'builtAt',
            'builtWith',
            'lastRun',
            'schemaVersion',
        ]);
        expect(fs.existsSync(path.join(out, '.last-run-times.json'))).toBe(true);
    });
});
