import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { runAssetJob, type JobEvent } from './job.js';
import { readRunTimes, writeRunTimes } from './run-times.js';
import { AssetWriter } from './writer.js';

/* What a finished run keeps of its own waiting (MAP-653 to MAP-655). */

afterEach(() => vi.restoreAllMocks());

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
    afterEvent?: (event: JobEvent) => void;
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
            onEvent: event => {
                events.push(event);
                opts.afterEvent?.(event);
            },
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
        /* the cancelled run stored m1 and m3 (the player's place first) and stopped before m2; this run keeps m1 and m3, so this run lands only m2, and not the player's place */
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
        /* one part stale again, the player's place kept: it lands nothing in this run */
        const stamps = path.join(first.out, '.extract-stamps.json');
        const text: string = fs.readFileSync(stamps, 'utf8');
        const parsed: { assets: Record<string, unknown> } = JSON.parse(text);
        delete parsed.assets.m1;
        fs.writeFileSync(stamps, JSON.stringify(parsed));
        const second = await build({
            dir: first.dir,
            firstLocation: 'm2',
            timesNow: steppingClock(),
        });
        expect(readRunTimes(second.out)).toMatchObject({
            firstPlaceAfterMs: 100,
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

    it("MAP-653: a run that throws leaves no times rather than an earlier run's, and the error surfaces", async () => {
        const first = await build({ firstLocation: 'm1' });
        expect(readRunTimes(first.out)).not.toBeNull();
        vi.spyOn(AssetWriter.prototype, 'finish').mockImplementation(() => {
            throw new Error('the lists could not be written');
        });
        fs.rmSync(path.join(first.out, '.extract-stamps.json'));
        await expect(build({ dir: first.dir, firstLocation: 'm1' })).rejects.toThrow(
            'the lists could not be written',
        );
        expect(readRunTimes(first.out)).toBeNull();
    });

    it('MAP-653: a run with nothing stale keeps the last good times', async () => {
        const first = await build({ firstLocation: 'm1', timesNow: steppingClock() });
        const earlier = readRunTimes(first.out);
        expect(earlier?.firstPlaceAfterMs).toBe(100);
        await build({ dir: first.dir, firstLocation: 'm1' });
        expect(readRunTimes(first.out)).toEqual(earlier);
    });

    it('MAP-653: a times file that cannot be written does not turn a done run into a failed one', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-times-'));
        fs.mkdirSync(path.join(dir, 'out', '.last-run-times.json'), { recursive: true });
        const { out } = await build({ dir, firstLocation: 'm1' });
        const record: unknown = JSON.parse(
            fs.readFileSync(path.join(out, '.last-build.json'), 'utf8'),
        );
        expect(record).toMatchObject({ lastRun: { outcome: 'done' } });
    });

    it("MAP-653: the clock starts at the run's first line, before the parts are listed", async () => {
        const order: string[] = [];
        await build({
            firstLocation: 'm1',
            timesNow: () => {
                order.push('clock');
                return 0;
            },
            afterEvent: event => order.push(event.kind),
        });
        expect(order[0]).toBe('clock');
        expect(order.indexOf('clock')).toBeLessThan(order.indexOf('listed'));
    });

    it('MAP-655: a place that landed before the player walked into it leaves its time empty', async () => {
        let enter: (place: string | null) => void = () => {};
        const { out } = await build({
            firstLocation: null,
            timesNow: steppingClock(),
            onPlace: move => {
                enter = move;
            },
            afterEvent: event => {
                if (event.kind === 'built' && event.id === 'm2') enter('m1');
            },
        });
        expect(readRunTimes(out)).toMatchObject({ firstPlaceAfterMs: 100, ownPlaceAfterMs: null });
    });
});

describe('writing the times', () => {
    it('MAP-653: a write that fails midway leaves the earlier file whole and no temp file', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-times-write-'));
        const earlier = {
            schemaVersion: 1 as const,
            began: '2027-01-01T00:00:00.000Z',
            firstPlaceAfterMs: 1,
            ownPlaceAfterMs: null,
            builders: 1,
        };
        writeRunTimes(dir, earlier);
        expect(() =>
            writeRunTimes(
                dir,
                { ...earlier, began: '2027-01-02T00:00:00.000Z' },
                {
                    writeFile: (file, text) => {
                        fs.writeFileSync(file, text.slice(0, 10));
                        throw new Error('the disk is full');
                    },
                },
            ),
        ).toThrow('the disk is full');
        expect(readRunTimes(dir)).toEqual(earlier);
        expect(fs.readdirSync(dir)).toEqual(['.last-run-times.json']);
    });
});
