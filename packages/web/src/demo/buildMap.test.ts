import { describe, expect, it } from 'vitest';
import { buildMap, MAP_BUILD_LIMIT_MS, type JobWorker } from './buildMap.js';
import type { MapJobRequest } from './mapJob.js';

const job: MapJobRequest = {
    pluginCode: 'x',
    pluginId: 'p',
    gameId: 'doom',
    inputs: [{ name: 'a.wad', bytes: new ArrayBuffer(4) }],
    quickJsWasm: new ArrayBuffer(2),
};

function fakeWorker(reply: (w: JobWorker) => void): JobWorker & { stopped: number } {
    const w = {
        stopped: 0,
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        terminate: () => {
            w.stopped++;
        },
        postMessage: () => queueMicrotask(() => reply(w)),
    };
    return w;
}
/* what a Worker's `onerror` is given (jsdom-free tests have no ErrorEvent class) */
const errorEvent = (message: string): ErrorEvent =>
    Object.assign(new Event('error'), { message }) as ErrorEvent;
const say = (w: JobWorker, data: unknown) => w.onmessage?.(new MessageEvent('message', { data }));

describe('building the map in a worker', () => {
    it("DEMO-07: what the worker wrote becomes the PC's own answers for the game's local assets", async () => {
        const w = fakeWorker(x =>
            say(x, {
                type: 'done',
                files: [
                    ['maps/a.svg', '<svg/>'],
                    ['navs/a.json', '{}'],
                ],
                built: 1,
                failed: [],
                notes: [],
            }),
        );
        const routes = await buildMap(w, job);
        expect(routes['/local-assets/doom/maps/a.svg']).toMatchObject({
            contentType: 'image/svg+xml',
            body: '<svg/>',
        });
        expect(routes['/local-assets/doom/navs/a.json']?.contentType).toMatch(/json/);
        expect(w.stopped).toBeGreaterThan(0);
    });

    it('DEMO-21: a failed asset, an error, a stranger reply and a silent worker are all errors, and the worker is stopped', async () => {
        const failed = fakeWorker(x =>
            say(x, {
                type: 'done',
                files: [],
                built: 1,
                failed: [{ id: 'e1m1', error: 'bad' }],
                notes: [],
            }),
        );
        await expect(buildMap(failed, job)).rejects.toThrow(/e1m1: bad/);
        const errored = fakeWorker(x => say(x, { type: 'error', message: 'no WAD' }));
        await expect(buildMap(errored, job)).rejects.toThrow('no WAD');
        const stranger = fakeWorker(x => say(x, { hello: 1 }));
        await expect(buildMap(stranger, job)).rejects.toThrow(/not its own/);
        const silent = fakeWorker(() => undefined);
        await expect(buildMap(silent, job, { limitMs: 20 })).rejects.toThrow(/was stopped/);
        for (const w of [failed, errored, stranger, silent]) expect(w.stopped).toBeGreaterThan(0);
    });

    it('DEMO-21: a run that built nothing is not a built map', async () => {
        const w = fakeWorker(x =>
            say(x, { type: 'done', files: [], built: 0, failed: [], notes: [] }),
        );
        await expect(buildMap(w, job)).rejects.toThrow(/nothing was built/);
    });

    it("DEMO-21: a Worker that fails to load says so, a reply that cannot be decoded is an error at once, and the limit stays under the page check's wait", async () => {
        const noLoad = fakeWorker(x => x.onerror?.(errorEvent('')));
        await expect(buildMap(noLoad, job)).rejects.toThrow(/its script did not load/);
        const withMessage = fakeWorker(x => x.onerror?.(errorEvent('boom')));
        await expect(buildMap(withMessage, job)).rejects.toThrow('the map builder failed: boom');
        const undecodable = fakeWorker(x => x.onmessageerror?.(new MessageEvent('messageerror')));
        await expect(buildMap(undecodable, job)).rejects.toThrow(/could not be read/);
        expect(noLoad.stopped + withMessage.stopped + undecodable.stopped).toBe(3);
        expect(MAP_BUILD_LIMIT_MS).toBeLessThanOrEqual(180_000);
    });

    it("DEMO-36: the Worker's progress reaches the page as it comes, and the run still ends on its reply", async () => {
        const seen: Array<[number, number]> = [];
        const w = fakeWorker(x => {
            say(x, { type: 'progress', done: 0, total: 2 });
            say(x, { type: 'progress', done: 1, total: 2 });
            say(x, {
                type: 'done',
                files: [['navs/a.json', '{}']],
                built: 2,
                failed: [],
                notes: [],
            });
        });
        const routes = await buildMap(w, job, { onProgress: (d, t) => seen.push([d, t]) });
        expect(seen).toEqual([
            [0, 2],
            [1, 2],
        ]);
        expect(Object.keys(routes)).toEqual(['/local-assets/doom/navs/a.json']);
        const bad = fakeWorker(x => say(x, { type: 'progress', done: -1, total: 2 }));
        await expect(buildMap(bad, job)).rejects.toThrow(/not its own/);
    });

    it("MAP-52, DEMO-36: the files of a part the Worker has stored reach the page as the PC's answers before the run ends", async () => {
        const parts: Array<Record<string, unknown>> = [];
        const w = fakeWorker(x => {
            say(x, { type: 'part', files: [['manifest.json', '{}']] });
            say(x, { type: 'part', files: [['maps/b.svg', '<svg/>']] });
            say(x, {
                type: 'done',
                files: [['manifest.json', '{}']],
                built: 2,
                failed: [],
                notes: [],
            });
        });
        await buildMap(w, job, { onPart: routes => parts.push(routes) });
        expect(parts.map(p => Object.keys(p))).toEqual([
            ['/local-assets/doom/manifest.json'],
            ['/local-assets/doom/maps/b.svg'],
        ]);
        expect(parts[1]?.['/local-assets/doom/maps/b.svg']).toMatchObject({
            contentType: 'image/svg+xml',
            body: '<svg/>',
        });
        const bad = fakeWorker(x => say(x, { type: 'part', files: [['a', 1]] }));
        await expect(buildMap(bad, job)).rejects.toThrow(/not its own/);
    });

    it('DEMO-07: the Worker is sent the files as transferables, so they are not copied', async () => {
        const sent: Transferable[][] = [];
        const w = fakeWorker(x => say(x, { type: 'error', message: 'stop' }));
        const post = w.postMessage.bind(w);
        w.postMessage = (message, transfer) => {
            sent.push(transfer);
            post(message, transfer);
        };
        await expect(buildMap(w, job)).rejects.toThrow('stop');
        expect(sent[0]).toEqual([job.inputs[0]?.bytes, job.quickJsWasm]);
    });
});
