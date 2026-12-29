import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    firstStartRig,
    ManualClock,
    pinFor,
    savedState,
    settled,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { PluginInstaller } from './installer.js';
import { FirstStartInstall } from './first-start.js';
import { tryAgainRoute } from './try-again-route.js';
import { readWantedFile } from './wanted-file.js';

/*
 * What a review of the first-start install found (PLUGINS-64 to 67): stopping, what a route
 * answers, plugin text kept out of what the player reads, a stale loop, the file's size, and
 * removing what was never installed.
 */

const seconds = (n: number) => n * 1000;
const urlOf = (pin: ReturnType<typeof pinFor>) => pin.entry.url;

/** A rig whose network answers "down", and holds a request for `held` until `release()`. */
function heldRig(pins: ReturnType<typeof pinFor>[]) {
    const rig = firstStartRig(pins);
    rig.net.offline = true;
    const gate = { held: null as string | null, release: () => {} };
    const make = () =>
        new PluginInstaller({
            ...rig.s.options(),
            fetch: async url => {
                rig.requests.push(url);
                if (url === gate.held) await new Promise<void>(r => (gate.release = r));
                throw new Error('the network is down');
            },
        });
    return { ...rig, gate, make };
}

describe('PLUGINS-65: stopping the daemon stops the install', () => {
    it('PLUGINS-65: stop during an in-flight download sets no timer and tries no next plugin', async () => {
        const a = pinFor('alpha');
        const b = pinFor('beta');
        const { requests, gate, make } = heldRig([a, b]);
        gate.held = urlOf(a);
        writeChoice(['alpha', 'beta']);
        const clock = new ManualClock();
        const loop = new FirstStartInstall(make(), wantedFile(), clock);
        const started = loop.start();
        await settled();
        expect(requests).toEqual([urlOf(a)]);
        loop.stop();
        gate.release();
        await started;
        await clock.advance(seconds(100_000));
        expect(requests).toEqual([urlOf(a)]);
    });

    it('PLUGINS-65: Try again after stop starts nothing', async () => {
        const a = pinFor('alpha');
        const { requests, make } = heldRig([a]);
        writeChoice(['alpha']);
        const loop = new FirstStartInstall(make(), wantedFile(), new ManualClock());
        await loop.start();
        loop.stop();
        expect((await loop.tryAgain('alpha')).kind).toBe('stopped');
        expect(requests).toHaveLength(1);
    });
});

describe('PLUGINS-66: the loop and Try again', () => {
    it('PLUGINS-66: a Try again during an earlier plugin starts the waits over, and the due loop does not try it again at once', async () => {
        const [a, b, c] = [pinFor('alpha'), pinFor('beta'), pinFor('gamma')];
        const { requests, gate, make } = heldRig([a, b, c]);
        writeChoice(['alpha', 'beta', 'gamma']);
        const clock = new ManualClock();
        const loop = new FirstStartInstall(make(), wantedFile(), clock);
        await loop.start();
        expect(requests).toHaveLength(3);
        gate.held = urlOf(a);
        await clock.advance(seconds(15));
        /* alpha's second try is in flight; gamma is tried again by the player meanwhile */
        const again = loop.tryAgain('gamma');
        gate.release();
        await again;
        await settled();
        expect(requests.filter(u => u === urlOf(c))).toHaveLength(2);
    });

    it('PLUGINS-66: a second Try again while one runs is answered busy', async () => {
        const a = pinFor('alpha');
        const { gate, make } = heldRig([a]);
        writeChoice(['alpha']);
        const loop = new FirstStartInstall(make(), wantedFile(), new ManualClock());
        await loop.start();
        gate.held = urlOf(a);
        const first = loop.tryAgain('alpha');
        await settled();
        expect(await loop.tryAgain('alpha')).toEqual({ kind: 'busy' });
        gate.release();
        await first;
    });

    it('PLUGINS-66: an id that is not wanted is answered as a refusal, not thrown', async () => {
        const { make } = heldRig([pinFor('alpha')]);
        const loop = new FirstStartInstall(make(), wantedFile(), new ManualClock());
        await loop.start();
        expect(await loop.tryAgain('alpha')).toMatchObject({ kind: 'not-wanted' });
    });
});

describe('PLUGINS-66: what the route answers', () => {
    let server: http.Server | null = null;
    afterEach(() => server?.close());

    async function ask(
        firstStart: Parameters<typeof tryAgainRoute>[0],
        wrap: (res: http.ServerResponse) => void = () => {},
    ) {
        const route = tryAgainRoute(firstStart);
        const listening = http.createServer((req, res) => {
            wrap(res);
            route.handle(req, res, '');
        });
        server = listening;
        await new Promise<void>(r => listening.listen(0, '127.0.0.1', r));
        const address = listening.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        const text = await new Promise<{ status: number; text: string }>((resolve, reject) => {
            const req = http.request(
                { host: '127.0.0.1', port, method: 'POST', path: '/x' },
                res => {
                    let body = '';
                    res.on('data', (c: Buffer) => (body += c.toString()));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, text: body }));
                },
            );
            req.on('error', reject);
            req.end(JSON.stringify({ pluginId: 'alpha' }));
        });
        return text;
    }

    it('PLUGINS-66: an error nobody planned for is answered 500 in fixed words, never its text', async () => {
        const answer = await ask({
            tryAgain: () => Promise.reject(new Error('C:\\secret\\path leaked')),
        });
        expect(answer.status).toBe(500);
        expect(answer.text).not.toContain('secret');
    });

    it.each([
        ['busy', { kind: 'busy' as const }],
        ['not-wanted', { kind: 'not-wanted' as const, reason: "alpha isn't waiting" }],
    ])('PLUGINS-66: a refusal (%s) is answered 409', async (_name, result) => {
        const answer = await ask({ tryAgain: () => Promise.resolve(result) });
        expect(answer.status).toBe(409);
    });

    it('PLUGINS-66: a failure after the reply was sent does not write a second head', async () => {
        const unhandled: unknown[] = [];
        const watch = (e: unknown) => unhandled.push(e);
        process.on('unhandledRejection', watch);
        const answer = await ask(
            { tryAgain: () => Promise.resolve({ kind: 'installed' }) },
            res => {
                const end = res.end.bind(res);
                /* the reply goes out, then the stream throws, as a socket error can */
                res.end = ((...args: Parameters<typeof end>) => {
                    end(...args);
                    throw new Error('socket went away');
                }) as unknown as typeof res.end;
            },
        );
        expect(answer.status).toBe(200);
        await settled();
        process.off('unhandledRejection', watch);
        expect(unhandled).toEqual([]);
    });
});

describe('PLUGINS-64: plugin text stays out of the reason', () => {
    const HOSTILE = 'visit https://evil.example/?t=SECRET for details';

    it("PLUGINS-64: an error from the plugin's own load is kept as a fixed sentence, and logged apart", async () => {
        const a = pinFor('alpha');
        const rig = firstStartRig([a]);
        writeChoice(['alpha']);
        const options = rig.s.options();
        /* a throw from outside the loader's own checks, which wrap what a plugin said */
        vi.spyOn(options.fileGrants, 'forget').mockImplementation(() => {
            throw new Error(HOSTILE);
        });
        const installer = new PluginInstaller(options);
        const loop = new FirstStartInstall(installer, wantedFile(), new ManualClock());
        await loop.start();
        const reason = savedState().wanted.alpha?.reason ?? '';
        expect(reason).toBe('it could not be installed');
        expect(
            fs.readFileSync(path.join(path.dirname(wantedFile()), 'installed.json'), 'utf8'),
        ).not.toContain('evil.example');
        const outcome = await loop.tryAgain('alpha');
        expect(JSON.stringify(outcome)).not.toContain('evil.example');
    });

    it("PLUGINS-64: the core's own words (a rejected version, the network's) are still kept", async () => {
        const a = pinFor('alpha');
        const rig = firstStartRig([a]);
        rig.net.offline = true;
        writeChoice(['alpha']);
        const loop = new FirstStartInstall(rig.make(), wantedFile(), new ManualClock());
        await loop.start();
        expect(savedState().wanted.alpha?.reason).toMatch(/network is down/);
    });
});

describe('PLUGINS-61: the choice file is small and a file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wanted-file-'));

    it('PLUGINS-61: a file past 16 KB is unreadable, though it is JSON', () => {
        const big = path.join(dir, 'big.json');
        fs.writeFileSync(
            big,
            JSON.stringify({ installId: 'one', ids: [] }) + ' '.repeat(20 * 1024),
        );
        expect(readWantedFile(big, 5)).toMatchObject({
            kind: 'unreadable',
            reason: expect.stringContaining('16 KB'),
        });
    });

    it('PLUGINS-61: a folder where the file should be is unreadable', () => {
        const folder = path.join(dir, 'folder.json');
        fs.mkdirSync(folder);
        expect(readWantedFile(folder, 5).kind).toBe('unreadable');
    });
});

describe('PLUGINS-67: removing a wanted plugin that was never installed', () => {
    it('PLUGINS-67: remove drops it from wanted instead of throwing, and a later start does not put it back', async () => {
        const a = pinFor('alpha');
        const { requests, make } = firstStartRig([a]);
        writeChoice(['alpha']);
        const installer = make();
        await installer.adoptChoice(wantedFile());
        expect(Object.keys(installer.wanted())).toEqual(['alpha']);
        await installer.remove('alpha');
        expect(installer.wanted()).toEqual({});
        expect(savedState().wanted).toEqual({});
        await new FirstStartInstall(make(), wantedFile(), new ManualClock()).start();
        expect(requests).toEqual([]);
    });

    it('PLUGINS-67: an id that is neither installed nor wanted is still refused', async () => {
        const { make } = firstStartRig([pinFor('alpha')]);
        await expect(make().remove('nosuch')).rejects.toThrow(/wasn't added by URL/);
    });
});
