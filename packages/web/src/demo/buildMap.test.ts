import { describe, expect, it } from 'vitest';
import { buildMap, type JobWorker } from './buildMap.js';
import type { MapJobRequest } from './mapJob.js';

const job: MapJobRequest = {
    pluginCode: 'x',
    pluginId: 'p',
    gameId: 'doom',
    wad: new ArrayBuffer(4),
    wadName: 'a.wad',
    quickJsWasm: 'q.wasm',
};

function fakeWorker(reply: (w: JobWorker) => void): JobWorker & { stopped: number } {
    const w = {
        stopped: 0,
        onmessage: null,
        onerror: null,
        terminate: () => {
            w.stopped++;
        },
        postMessage: () => queueMicrotask(() => reply(w)),
    };
    return w;
}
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
        await expect(buildMap(silent, job, 20)).rejects.toThrow(/was stopped/);
        for (const w of [failed, errored, stranger, silent]) expect(w.stopped).toBeGreaterThan(0);
    });

    it('DEMO-21: a run that built nothing is not a built map', async () => {
        const w = fakeWorker(x =>
            say(x, { type: 'done', files: [], built: 0, failed: [], notes: [] }),
        );
        await expect(buildMap(w, job)).rejects.toThrow(/nothing was built/);
    });
});
