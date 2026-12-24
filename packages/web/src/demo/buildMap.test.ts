import { describe, expect, it } from 'vitest';
import { MAP_BUILD_LIMIT_MS, openMapBuilder, type JobWorker } from './buildMap.js';
import type { LevelRequest, MapJobRequest } from './mapJob.js';

const job: MapJobRequest = {
    pluginCode: 'x',
    pluginId: 'p',
    gameId: 'doom',
    inputs: [{ name: 'a.wad', bytes: new ArrayBuffer(4) }],
    quickJsWasm: new ArrayBuffer(2),
};

/* a Worker that answers each message with `reply` (the open, then each place asked for) */
function fakeWorker(
    reply: (w: JobWorker, message: MapJobRequest | LevelRequest) => void,
): JobWorker & { stopped: number; asked: Array<MapJobRequest | LevelRequest> } {
    const w = {
        stopped: 0,
        asked: [] as Array<MapJobRequest | LevelRequest>,
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        terminate: () => {
            w.stopped++;
        },
        postMessage: (message: MapJobRequest | LevelRequest) => {
            w.asked.push(message);
            queueMicrotask(() => reply(w, message));
        },
    };
    return w;
}
/* what a Worker's `onerror` is given (jsdom-free tests have no ErrorEvent class) */
const errorEvent = (message: string): ErrorEvent =>
    Object.assign(new Event('error'), { message }) as ErrorEvent;
const say = (w: JobWorker, data: unknown) => w.onmessage?.(new MessageEvent('message', { data }));
const opened = { type: 'opened', notes: [] };
const levelDone = (location: string, over: object = {}) => ({
    type: 'level',
    location,
    matched: 1,
    built: 1,
    failed: [],
    ...over,
});
/* opens, then answers each place with `answer` */
const worker = (answer: (w: JobWorker, location: string) => void) =>
    fakeWorker((w, m) => (!('type' in m) ? say(w, opened) : answer(w, m.location)));

describe('the map builder in a worker', () => {
    it('DEMO-51: the Worker is opened with the files once, then asked for a place at a time, and answers each with what was built', async () => {
        const w = worker((x, location) => say(x, levelDone(location, { built: 3 })));
        const builder = await openMapBuilder(w, job);
        expect(await builder.level('e1m1')).toEqual({ matched: 1, built: 3, failed: [] });
        expect(await builder.level('e1m2')).toMatchObject({ built: 3 });
        expect(w.asked).toEqual([
            job,
            { type: 'level', location: 'e1m1' },
            { type: 'level', location: 'e1m2' },
        ]);
        /* nothing was asked of the Worker but what the page needed */
        expect(w.stopped).toBe(0);
        builder.close();
        expect(w.stopped).toBe(1);
        await expect(builder.level('e1m3')).rejects.toThrow(/was closed/);
    });

    it("DEMO-55: a part that failed is in its place's answer and the Worker goes on with the next place", async () => {
        const w = worker((x, location) =>
            say(
                x,
                location === 'e1m1'
                    ? levelDone(location, { built: 0, failed: [{ id: 'e1m1', error: 'bad' }] })
                    : levelDone(location),
            ),
        );
        const builder = await openMapBuilder(w, job);
        expect(await builder.level('e1m1')).toMatchObject({
            failed: [{ id: 'e1m1', error: 'bad' }],
        });
        expect(await builder.level('e1m2')).toMatchObject({ built: 1, failed: [] });
        expect(w.stopped).toBe(0);
    });

    it('DEMO-55: an error, a stranger reply, an unasked reply and a silent worker stop it for good: the place being built and each later one say why', async () => {
        const errored = worker(x => say(x, { type: 'error', message: 'no WAD' }));
        const b1 = await openMapBuilder(errored, job);
        await expect(b1.level('a')).rejects.toThrow('no WAD');
        await expect(b1.level('b')).rejects.toThrow('no WAD');
        const stranger = worker(x => say(x, { hello: 1 }));
        const b2 = await openMapBuilder(stranger, job);
        await expect(b2.level('a')).rejects.toThrow(/not its own/);
        const unasked = worker(x => say(x, opened));
        const b3 = await openMapBuilder(unasked, job);
        await expect(b3.level('a')).rejects.toThrow(/not asked/);
        const silent = worker(() => undefined);
        const b4 = await openMapBuilder(silent, job, { limitMs: 20 });
        await expect(b4.level('a')).rejects.toThrow(/was stopped/);
        for (const w of [errored, stranger, unasked, silent]) expect(w.stopped).toBe(1);
    });

    it('DEMO-55: a Worker that does not open, that fails to load or sends what cannot be decoded is an error at once, and it is stopped', async () => {
        const refuses = fakeWorker(x => say(x, { type: 'error', message: 'no WAD' }));
        await expect(openMapBuilder(refuses, job)).rejects.toThrow('no WAD');
        const wrongFirst = fakeWorker(x => say(x, levelDone('a')));
        await expect(openMapBuilder(wrongFirst, job)).rejects.toThrow(/not asked/);
        const noLoad = fakeWorker(x => x.onerror?.(errorEvent('')));
        await expect(openMapBuilder(noLoad, job)).rejects.toThrow(/its script did not load/);
        const withMessage = fakeWorker(x => x.onerror?.(errorEvent('boom')));
        await expect(openMapBuilder(withMessage, job)).rejects.toThrow(
            'the map builder failed: boom',
        );
        const undecodable = fakeWorker(x => x.onmessageerror?.(new MessageEvent('messageerror')));
        await expect(openMapBuilder(undecodable, job)).rejects.toThrow(/could not be read/);
        const silent = fakeWorker(() => undefined);
        await expect(openMapBuilder(silent, job, { limitMs: 20 })).rejects.toThrow(/was stopped/);
        for (const w of [refuses, wrongFirst, noLoad, withMessage, undecodable, silent])
            expect(w.stopped).toBe(1);
        expect(MAP_BUILD_LIMIT_MS).toBeLessThanOrEqual(180_000);
    });

    it("DEMO-36, DEMO-53: the Worker's progress reaches the page as it comes, and a place ends on its reply", async () => {
        const seen: Array<[number, number]> = [];
        const w = worker((x, location) => {
            say(x, { type: 'progress', done: 0, total: 2 });
            say(x, { type: 'progress', done: 1, total: 2 });
            say(x, levelDone(location));
        });
        const builder = await openMapBuilder(w, job, { onProgress: (d, t) => seen.push([d, t]) });
        await builder.level('a');
        expect(seen).toEqual([
            [0, 2],
            [1, 2],
        ]);
        const bad = worker(x => say(x, { type: 'progress', done: -1, total: 2 }));
        await expect((await openMapBuilder(bad, job)).level('a')).rejects.toThrow(/not its own/);
    });

    it("MAP-52, DEMO-36: the files of a part the Worker has stored reach the page as the PC's answers before the place ends", async () => {
        const parts: Array<Record<string, unknown>> = [];
        const w = worker((x, location) => {
            say(x, { type: 'part', files: [['manifest.json', '{}']] });
            say(x, { type: 'part', files: [['maps/b.svg', '<svg/>']] });
            say(x, levelDone(location));
        });
        const builder = await openMapBuilder(w, job, { onPart: routes => parts.push(routes) });
        await builder.level('b');
        expect(parts.map(p => Object.keys(p))).toEqual([
            ['/local-assets/doom/manifest.json'],
            ['/local-assets/doom/maps/b.svg'],
        ]);
        expect(parts[1]?.['/local-assets/doom/maps/b.svg']).toMatchObject({
            contentType: 'image/svg+xml',
            body: '<svg/>',
        });
        const bad = worker(x => say(x, { type: 'part', files: [['a', 1]] }));
        await expect((await openMapBuilder(bad, job)).level('a')).rejects.toThrow(/not its own/);
    });

    it('DEMO-07: the Worker is sent the files as transferables, so they are not copied', async () => {
        const sent: Transferable[][] = [];
        const w = worker(x => say(x, levelDone('a')));
        const post = w.postMessage.bind(w);
        w.postMessage = (message, transfer) => {
            sent.push(transfer);
            post(message, transfer);
        };
        await (await openMapBuilder(w, job)).level('a');
        expect(sent[0]).toEqual([job.inputs[0]?.bytes, job.quickJsWasm]);
        expect(sent[1]).toEqual([]);
    });
});
