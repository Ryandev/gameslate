import http from 'node:http';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CROSS_ORIGIN } from '../network/access.js';
import { ONLY_PC } from '../pairing/pairing.js';
import {
    firstStartRig,
    ManualClock,
    pinFor,
    savedState,
    wantedFile,
    writeChoice,
} from '../testing/first-start-rig.js';
import { routeServer } from '../testing/route-server.js';
import { versionOn } from '../testing/install-harness.js';
import { FirstStartInstall, RETRY_WAITS_MS } from './first-start.js';
import { InstallRoutes } from './install-routes.js';

/*
 * The loop at the daemon's start, its retries and "Try again" (PLUGINS-64 to 66). What the choice
 * file says is first-start-choice.test.ts.
 */

const SECOND = 1000;
const seconds = (n: number) => n * SECOND;
/* when each retry is due, counted from the first try */
const RETRY_AT = [15, 75, 375, 1275, 4875].map(seconds);

afterEach(() => vi.useRealTimers());

describe('PLUGINS-64: each wanted plugin, one at a time', () => {
    it('PLUGINS-64: installs each wanted id with one request for its pinned zip, and drops it from wanted', async () => {
        const a = pinFor('alpha');
        const b = pinFor('beta');
        const { requests, make } = firstStartRig([a, b]);
        writeChoice(['alpha', 'beta']);
        const installer = make();
        await new FirstStartInstall(installer, wantedFile()).start();
        expect(requests).toEqual([a.entry.url, b.entry.url]);
        expect(versionOn('alpha')).toBe('1.0.0');
        expect(versionOn('beta')).toBe('1.0.0');
        expect(installer.wanted()).toEqual({});
    });

    it('PLUGINS-64: a plugin that fails stays wanted with its reason, never fails the start, and the next one installs', async () => {
        const a = pinFor('alpha');
        const b = pinFor('beta');
        const { s, requests, make } = firstStartRig([a, b]);
        /* alpha's release is gone: 404, which is not the network's fault */
        s.routes.delete(a.entry.url);
        writeChoice(['alpha', 'beta']);
        const installer = make();
        await expect(
            new FirstStartInstall(installer, wantedFile()).start(),
        ).resolves.toBeUndefined();
        expect(requests).toEqual([a.entry.url, b.entry.url]);
        expect(versionOn('beta')).toBe('1.0.0');
        expect(Object.keys(installer.wanted())).toEqual(['alpha']);
        expect(savedState().wanted.alpha?.reason).toMatch(/HTTP 404/);
    });

    it('PLUGINS-64: a plugin already installed or loaded is dropped from wanted with no request', async () => {
        const a = pinFor('alpha');
        const { requests, make } = firstStartRig([a]);
        writeChoice(['alpha']);
        const installer = make();
        await installer.adoptChoice(wantedFile());
        await installer.installKnown('alpha', a.entry.sha256);
        expect(requests).toHaveLength(1);
        /* the record from before the install: wanted again, as an older core might have kept it */
        const outcome = await make()
            .installWanted('alpha')
            .catch((e: unknown) => e);
        expect(String(outcome)).toMatch(/isn't a plugin the installer chose/);
        expect(requests).toHaveLength(1);
    });
});

describe('PLUGINS-65: retries on the monotonic clock', () => {
    it('PLUGINS-65: a network failure is tried again after 15 s, 1, 5 and 15 min and 1 h, and then no more', async () => {
        const a = pinFor('alpha');
        const { net, requests, make } = firstStartRig([a]);
        net.offline = true;
        writeChoice(['alpha']);
        const clock = new ManualClock();
        const at: number[] = [];
        const installer = make();
        const loop = new FirstStartInstall(
            {
                adoptChoice: f => installer.adoptChoice(f),
                wanted: () => installer.wanted(),
                installWanted: id => {
                    at.push(clock.now());
                    return installer.installWanted(id);
                },
            },
            wantedFile(),
            clock,
        );
        await loop.start();
        expect(RETRY_WAITS_MS).toEqual([15, 60, 300, 900, 3600].map(seconds));
        expect(at).toEqual([0]);
        await clock.advance(seconds(14.9));
        expect(at).toEqual([0]);
        await clock.advance(seconds(100_000));
        /* the first try and five retries, each at its own moment, then silence */
        expect(at).toEqual([0, ...RETRY_AT]);
        expect(requests).toHaveLength(6);
        expect(savedState().wanted.alpha?.reason).toMatch(/network is down/);
    });

    it('PLUGINS-65: the network coming back installs it at the next retry, and the retries stop', async () => {
        const a = pinFor('alpha');
        const { net, requests, make } = firstStartRig([a]);
        net.offline = true;
        writeChoice(['alpha']);
        const clock = new ManualClock();
        const installer = make();
        const loop = new FirstStartInstall(installer, wantedFile(), clock);
        await loop.start();
        net.offline = false;
        await clock.advance(seconds(15));
        expect(versionOn('alpha')).toBe('1.0.0');
        expect(installer.wanted()).toEqual({});
        await clock.advance(seconds(100_000));
        expect(requests).toHaveLength(2);
    });

    it('PLUGINS-65: a hash that differs is not tried again by itself, and the next plugin goes on', async () => {
        const a = pinFor('alpha');
        const b = pinFor('beta');
        const { s, requests, make } = firstStartRig([a, b]);
        s.routes.set(a.entry.url, Buffer.from('not the pinned zip'));
        const clock = new ManualClock();
        const installer = make();
        writeChoice(['alpha', 'beta']);
        await new FirstStartInstall(installer, wantedFile(), clock).start();
        await clock.advance(seconds(100_000));
        expect(requests).toHaveLength(2);
        expect(savedState().wanted.alpha?.reason).toMatch(/sha256/);
    });

    it('PLUGINS-65: a later start begins again, with its own five retries', async () => {
        const a = pinFor('alpha');
        const { net, requests, make } = firstStartRig([a]);
        net.offline = true;
        writeChoice(['alpha']);
        const first = new ManualClock();
        await new FirstStartInstall(make(), wantedFile(), first).start();
        await first.advance(seconds(100_000));
        expect(requests).toHaveLength(6);
        const second = new ManualClock();
        await new FirstStartInstall(make(), wantedFile(), second).start();
        await second.advance(seconds(100_000));
        expect(requests).toHaveLength(12);
    });

    it('PLUGINS-65: with no clock passed, the real monotonic clock steps the waits', async () => {
        vi.useFakeTimers();
        const a = pinFor('alpha');
        const { net, requests, make } = firstStartRig([a]);
        net.offline = true;
        writeChoice(['alpha']);
        const loop = new FirstStartInstall(make(), wantedFile());
        await loop.start();
        expect(requests).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(14_000);
        expect(requests).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(requests).toHaveLength(2);
        loop.stop();
        await vi.advanceTimersByTimeAsync(3_600_000);
        expect(requests).toHaveLength(2);
    });
});

describe('PLUGINS-66: Try again', () => {
    it('PLUGINS-66: tries at once and starts the waits over', async () => {
        const a = pinFor('alpha');
        const { net, requests, make } = firstStartRig([a]);
        net.offline = true;
        writeChoice(['alpha']);
        const clock = new ManualClock();
        const loop = new FirstStartInstall(make(), wantedFile(), clock);
        await loop.start();
        await clock.advance(seconds(15 + 60));
        expect(requests).toHaveLength(3);
        /* now waiting for 5 minutes; Try again goes at once, and the next wait is 15 s again */
        const outcome = await loop.tryAgain('alpha');
        expect(outcome.kind).toBe('network');
        expect(requests).toHaveLength(4);
        await clock.advance(seconds(14));
        expect(requests).toHaveLength(4);
        await clock.advance(seconds(1));
        expect(requests).toHaveLength(5);
        net.offline = false;
        expect((await loop.tryAgain('alpha')).kind).toBe('installed');
        expect(versionOn('alpha')).toBe('1.0.0');
        await clock.advance(seconds(100_000));
        expect(requests).toHaveLength(6);
    });

    it('PLUGINS-66: a plugin that is not wanted is refused', async () => {
        const { make } = firstStartRig([pinFor('alpha')]);
        const loop = new FirstStartInstall(make(), wantedFile(), new ManualClock());
        await loop.start();
        expect(await loop.tryAgain('alpha')).toMatchObject({
            kind: 'not-wanted',
            reason: expect.stringMatching(/isn't waiting to be installed/),
        });
    });
});

describe('PLUGINS-66: the route', () => {
    let server: http.Server | null = null;
    afterEach(() => server?.close());

    /* the start finds the network down; `backOnline` has it up again when the route is asked */
    async function post(body: unknown, headers: Record<string, string> = {}, backOnline = false) {
        server?.close();
        const rig = firstStartRig([pinFor('alpha')]);
        rig.net.offline = true;
        writeChoice(['alpha']);
        const routes = new InstallRoutes(rig.make(), () => 0, wantedFile(), new ManualClock());
        await routes.firstStart?.start();
        rig.net.offline = !backOnline;
        const before = rig.requests.length;
        const listening = routeServer(routes.routes());
        server = listening;
        await new Promise<void>(r => listening.listen(0, '127.0.0.1', r));
        const address = listening.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        const sent = await new Promise<{ status: number; text: string }>((resolve, reject) => {
            const req = http.request(
                {
                    host: '127.0.0.1',
                    port,
                    path: '/api/plugins/try-again',
                    method: 'POST',
                    /* a Host given here is the one the route sees (fetch would not let it be set) */
                    headers: { 'content-type': 'application/json', ...headers },
                },
                res => {
                    let text = '';
                    res.on('data', (c: Buffer) => (text += c.toString()));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
                },
            );
            req.on('error', reject);
            req.end(JSON.stringify(body));
        });
        return {
            status: sent.status,
            json: JSON.parse(sent.text),
            made: rig.requests.length - before,
        };
    }

    it('PLUGINS-66: from the PC it tries the plugin at once and answers what came of it', async () => {
        const answer = await post({ pluginId: 'alpha' });
        expect(answer.status).toBe(200);
        expect(answer.json).toMatchObject({ outcome: 'network' });
        expect(answer.made).toBe(1);
        const ok = await post({ pluginId: 'alpha' }, {}, true);
        expect(ok.json).toEqual({ outcome: 'installed', reason: null });
    });

    it.each<[string, Record<string, string>, string]>([
        ['a foreign Origin', { origin: 'https://evil.example' }, CROSS_ORIGIN],
        ['a Host that is not a loopback name', { host: 'gamingpc.local:4310' }, ONLY_PC],
        ['a proxy header', { 'x-forwarded-for': '192.168.1.20' }, ONLY_PC],
    ])('PLUGINS-66: %s is refused, and nothing is fetched', async (_name, headers, error) => {
        const answer = await post({ pluginId: 'alpha' }, headers);
        expect(answer.status).toBe(403);
        expect(answer.json).toEqual({ error });
        expect(answer.made).toBe(0);
    });

    it('PLUGINS-66: an id that is not wanted is refused with its reason, and a body that is not an id with 400', async () => {
        const other = await post({ pluginId: 'nosuch' });
        expect(other.status).toBe(409);
        expect(other.json.error).toMatch(/isn't waiting/);
        const bad = await post({ pluginId: 'No Such!' });
        expect(bad.status).toBe(400);
        expect(bad.made).toBe(0);
    });

    it('PLUGINS-66: the plugin routes keep no try-again route when there is no choice file to read', () => {
        const { make } = firstStartRig([pinFor('alpha')]);
        const paths = new InstallRoutes(make(), () => 0).routes().map(r => path.basename(r.path));
        expect(paths).not.toContain('try-again');
    });
});
