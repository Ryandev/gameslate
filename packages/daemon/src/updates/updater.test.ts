import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    manifestBytes,
    newKey,
    publishRelease,
    signed,
    statementFile,
    testerRelease,
    type TestKey,
    type TesterRelease,
} from '../testing/tester-release.js';
import { KeptNotes } from './kept-notes.js';
import { keyIdOf, sha256Hex } from './signed-files.js';
import { updateStatementRecord, type StatementRecord } from './statement-record.js';
import { FIRST_STATE, writeUpdateState } from './update-state.js';
import { CHECK_EVERY_MS, FIRST_CHECK_AFTER_MS, RETRY_FAILED_AFTER_MS, Updater } from './updater.js';

let appDir = '';
beforeEach(() => {
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-updater-'));
});
afterEach(() => fs.rmSync(appDir, { recursive: true, force: true }));

const START = Date.parse('2026-12-17T12:00:00Z');
const MANIFEST =
    'https://github.com/mabelguide/mabelguide/releases/latest/download/update-manifest.json';
const isZip = (url: string) => url.endsWith('-windows.zip?sig=x');

/* The tester's folder with build 2.3.0 running, a fake GitHub, and an
 * updater over them; `publish` signs and serves a release with throwaway keys. */
function setup(
    opts: {
        installed?: string;
        rootKey?: 'none';
        floor?: { serial: number; sha256: string };
        record?: StatementRecord;
    } = {},
) {
    const updateDir = path.join(appDir, 'update');
    fs.mkdirSync(path.join(appDir, 'app'), { recursive: true });
    fs.writeFileSync(path.join(appDir, 'app', 'mabel.mjs'), '/* 2.3.0 */\n');
    const root = newKey();
    const release = newKey();
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const clock = { now: START };
    const game = { read: false };
    const restarts: number[] = [];
    /* what went through the zip's fetch, which has the long timeout */
    const zipFetches: string[] = [];
    /* runs as the zip's download starts */
    const onZip = { run: () => {} };
    const make = (
        floor: { serial: number; sha256: string } | null = opts.floor ?? null,
        installed = opts.installed ?? '2.3.0',
    ) =>
        new Updater({
            updateDir,
            installed,
            notes: new KeptNotes(appDir),
            rootKey: opts.rootKey === 'none' ? null : root.publicKey,
            floor,
            ...(opts.record ? { record: opts.record } : {}),
            fetch: net.fetch,
            fetchZip: url => {
                zipFetches.push(url);
                onZip.run();
                return net.fetch(url);
            },
            now: () => clock.now,
            isGameRead: () => game.read,
            restart: () => restarts.push(clock.now),
        });
    /* the switch turned off by the tester: what Check now does then (UPDATES-09) */
    const makeOff = (floor: { serial: number; sha256: string } | null = opts.floor ?? null) => {
        const updater = make(floor);
        updater.setOn(false);
        return updater;
    };
    const publish = (
        r: TesterRelease,
        o: { statement?: Buffer; statementKey?: TestKey; manifestKey?: TestKey } = {},
    ) => {
        const statement = o.statement ?? statementFile(1, release.publicKey);
        publishRelease(routes, r, {
            statement,
            statementSig: signed('statement', statement, o.statementKey ?? root),
            manifestSig: signed('manifest', r.manifest, o.manifestKey ?? release),
        });
    };
    const staged = () => fs.existsSync(path.join(updateDir, 'next', 'mabel.mjs'));
    return {
        updateDir,
        root,
        release,
        routes,
        net,
        clock,
        game,
        restarts,
        zipFetches,
        onZip,
        make,
        makeOff,
        publish,
        staged,
    };
}

type World = ReturnType<typeof setup>;

/* an updater with the switch on, a release of `version` published */
function switchedOn(s: World, version = '2.4.0') {
    s.publish(testerRelease(version));
    const updater = s.make();
    updater.setOn(true);
    return updater;
}

async function checkAfterStart(s: World, updater: Updater) {
    s.clock.now += FIRST_CHECK_AFTER_MS;
    await updater.tick();
}

describe('Updater: the switch and when it checks', () => {
    it('UPDATES-08: on by default: a first start checks by itself, a minute after it starts', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const updater = s.make();
        expect(updater.view()).toEqual({
            updater: true,
            installed: '2.3.0',
            on: true,
            lastCheckAt: null,
            status: { kind: 'not-checked' },
            staged: null,
        });
        await checkAfterStart(s, updater);
        expect(s.net.requests.length).toBeGreaterThan(0);
        expect(updater.view().status.kind).toBe('ready');
    });

    it('UPDATES-08: a saved off stays off, so nothing is fetched by itself', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        s.makeOff();
        const updater = s.make();
        expect(updater.view()).toEqual({
            updater: true,
            installed: '2.3.0',
            on: false,
            lastCheckAt: null,
            status: { kind: 'not-checked' },
            staged: null,
        });
        s.clock.now += CHECK_EVERY_MS * 3;
        await updater.tick();
        expect(s.net.requests).toEqual([]);
    });
    it('UPDATES-07: a build with no root key refuses every check before fetching, and says why', async () => {
        const s = setup({ rootKey: 'none' });
        s.publish(testerRelease('2.4.0'));
        const updater = s.make();
        expect(updater.view().status).toEqual({ kind: 'no-key' });
        expect(() => updater.setOn(true)).toThrow(/no update key/);
        await expect(updater.checkNow()).rejects.toThrow(/no update key/);
        await expect(updater.installNow()).rejects.toThrow(/no update key/);
        expect(s.net.requests).toEqual([]);
    });

    it('UPDATES-09: with the switch on, a check a minute after the start, then every 24 hours', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        s.clock.now += FIRST_CHECK_AFTER_MS - 1;
        await updater.tick();
        expect(s.net.requests).toEqual([]);
        s.clock.now += 1;
        await updater.tick();
        expect(s.net.requests).toContain(MANIFEST);
        expect(updater.view().lastCheckAt).toBe(s.clock.now);
        s.net.requests.length = 0;
        s.clock.now += CHECK_EVERY_MS - 1;
        await updater.tick();
        expect(s.net.requests).toEqual([]);
        s.clock.now += 1;
        await updater.tick();
        expect(s.net.requests).toContain(MANIFEST);
    });

    it('UPDATES-09: Check now with the switch off says what is available and downloads or stages nothing', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const updater = s.makeOff();
        await updater.checkNow();
        expect(updater.view().status).toEqual({
            kind: 'available',
            version: '2.4.0',
            notes: 'What changed in 2.4.0.',
        });
        expect(s.net.requests.some(isZip)).toBe(false);
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-20: a build that cannot be dropped fails the start, not a log line: the launcher would swap it in', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(s.staged()).toBe(true);
        fs.writeFileSync(path.join(s.updateDir, 'state.json'), '{"format":1,');
        fs.chmodSync(s.updateDir, 0o500);
        try {
            expect(() => s.make()).toThrow(/will install at the next start/);
        } finally {
            fs.chmodSync(s.updateDir, 0o700);
        }
        expect(s.staged()).toBe(true);
    });

    it('UPDATES-09: turned off and on again after this run’s check, it checks at the next tick', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        updater.setOn(false);
        s.net.requests.length = 0;
        s.clock.now += 60 * 60 * 1000;
        updater.setOn(true);
        await updater.tick();
        expect(s.net.requests).toContain(MANIFEST);
    });

    it('UPDATES-09: each start checks a minute in, however recent the last check', async () => {
        const s = setup();
        const first = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, first);
        s.net.requests.length = 0;
        s.clock.now += 60 * 60 * 1000;
        const again = s.make();
        await again.tick();
        expect(s.net.requests).toEqual([]);
        s.clock.now += FIRST_CHECK_AFTER_MS;
        await again.tick();
        expect(s.net.requests).toContain(MANIFEST);
    });

    it('UPDATES-09: a check that couldn’t reach GitHub is tried again an hour later, not a day', async () => {
        const s = setup();
        const updater = s.make();
        updater.setOn(true);
        await checkAfterStart(s, updater);
        expect(updater.view().status).toEqual({ kind: 'failed', reason: 'unreachable' });
        s.publish(testerRelease('2.4.0'));
        s.game.read = true;
        s.clock.now += RETRY_FAILED_AFTER_MS - 1;
        await updater.tick();
        expect(updater.view().status.kind).toBe('failed');
        s.clock.now += 1;
        await updater.tick();
        expect(updater.view().status).toMatchObject({ kind: 'ready', version: '2.4.0' });
    });

    it('UPDATES-09: after the clock is set back, the next tick checks, not the day the record names', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        s.clock.now += CHECK_EVERY_MS;
        await updater.tick();
        s.net.requests.length = 0;
        await updater.tick();
        expect(s.net.requests).toEqual([]);
        s.clock.now -= 60 * 60 * 1000;
        await updater.tick();
        expect(s.net.requests).toContain(MANIFEST);
    });

    it('UPDATES-09: two checks at once fetch once', async () => {
        const s = setup();
        const updater = switchedOn(s);
        await Promise.all([updater.checkNow(), updater.checkNow()]);
        expect(s.net.requests.filter(u => u === MANIFEST)).toHaveLength(1);
    });
});

describe('Updater: the checks, in order', () => {
    it('UPDATES-11: a release that passes every check is staged in update/next, app/ untouched', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(updater.view().status).toEqual({
            kind: 'ready',
            version: '2.4.0',
            notes: 'What changed in 2.4.0.',
        });
        expect(fs.readFileSync(path.join(s.updateDir, 'next', 'mabel.mjs'), 'utf8')).toBe(
            '/* Mabel 2.4.0 */\n',
        );
        /* only the zip's app/ is staged; the launcher outside it is never replaced */
        expect(fs.existsSync(path.join(s.updateDir, 'next', 'Mabel.cmd'))).toBe(false);
        /* UPDATES-16: the running build's files are never written */
        expect(fs.readFileSync(path.join(appDir, 'app', 'mabel.mjs'), 'utf8')).toBe(
            '/* 2.3.0 */\n',
        );
        expect(fs.readdirSync(s.updateDir).sort()).toEqual(['next', 'state.json']);
    });

    it('UPDATES-11: a statement not signed by the root key is refused before the manifest is fetched', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), { statementKey: newKey() });
        const updater = s.make();
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-signature' });
        expect(s.net.requests).not.toContain(MANIFEST);
    });

    it('UPDATES-02: a manifest signature never verifies as a statement, nor the other way round', async () => {
        const s = setup();
        const r = testerRelease('2.4.0');
        const statement = statementFile(1, s.release.publicKey);
        publishRelease(s.routes, r, {
            statement,
            statementSig: signed('manifest', statement, s.root),
            manifestSig: signed('manifest', r.manifest, s.release),
        });
        const updater = s.make();
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-signature' });
        publishRelease(s.routes, r, {
            statement,
            statementSig: signed('statement', statement, s.root),
            manifestSig: signed('statement', r.manifest, s.release),
        });
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-signature' });
    });

    it('UPDATES-11: a manifest signed by any key but the statement’s is refused, the zip never fetched', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), { manifestKey: s.root });
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-signature' });
        expect(s.net.requests.some(isZip)).toBe(false);
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-11: a manifest whose signature fails is fetched once more (a release published mid-check)', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const sigUrl =
            'https://release-assets.githubusercontent.com/github-production-release-asset/v2.4.0/update-manifest.json.sig?sig=x';
        const good = s.routes.get(sigUrl);
        s.routes.set(sigUrl, Buffer.from('{}'));
        const realFetch = s.net.fetch;
        let sigFetches = 0;
        const counting = new Updater({
            updateDir: s.updateDir,
            installed: '2.3.0',
            rootKey: s.root.publicKey,
            floor: null,
            fetch: url => {
                if (url === sigUrl && ++sigFetches === 2 && good) s.routes.set(sigUrl, good);
                return realFetch(url);
            },
            fetchZip: realFetch,
            now: () => s.clock.now,
            isGameRead: () => true,
            restart: () => {},
        });
        counting.setOn(true);
        await counting.checkNow();
        expect(sigFetches).toBe(2);
        expect(counting.view().status).toMatchObject({ kind: 'ready', version: '2.4.0' });
    });

    it('UPDATES-11: a zip that differs from the manifest by one byte is refused and nothing is staged', async () => {
        const s = setup();
        const r = testerRelease('2.4.0');
        const bad = Buffer.from(r.zip);
        bad[bad.length - 30] = (bad[bad.length - 30] ?? 0) ^ 1;
        s.publish({ ...r, zip: bad });
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'zip-mismatch' });
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-10: the zip comes through the long-timeout fetch; one longer than its manifest says is refused', async () => {
        const s = setup();
        const r = testerRelease('2.4.0');
        s.publish({ ...r, zip: Buffer.concat([r.zip, Buffer.from('x')]) });
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'too-large' });
        /* the zip and its redirect hops, and nothing else */
        const zipHops = s.net.requests.filter(u => u.includes('-windows.zip'));
        expect(zipHops.length).toBeGreaterThan(0);
        expect(s.zipFetches).toEqual(zipHops);
    });

    it('UPDATES-11: a manifest for another product is refused', async () => {
        const s = setup();
        const r = testerRelease('2.4.0');
        s.publish({ ...r, manifest: manifestBytes({ ...r.fields, product: 'other' }) });
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-invalid' });
        expect(s.zipFetches).toEqual([]);
        /* only a signature that fails is asked for again: a release may be going out just then */
        expect(s.net.requests.filter(url => url === MANIFEST)).toHaveLength(1);
    });

    it('UPDATES-11: a zip whose files aren’t the manifest’s (one missing, one changed) is refused', async () => {
        const s = setup();
        for (const change of [
            (files: Array<{ path: string; sha256: string }>) => files.slice(1),
            (files: Array<{ path: string; sha256: string }>) =>
                files.map((f, i) => (i === 0 ? { ...f, sha256: 'd'.repeat(64) } : f)),
        ]) {
            const r = testerRelease('2.4.0');
            const fields = { ...r.fields, files: change(r.fields.files as never) };
            s.publish({ ...r, manifest: manifestBytes(fields) });
            const updater = s.make();
            updater.setOn(true);
            await updater.checkNow();
            expect(updater.view().status).toEqual({ kind: 'refused', reason: 'files-mismatch' });
            expect(s.staged()).toBe(false);
        }
    });

    it('UPDATES-11: a manifest path Windows would read elsewhere is refused before the zip is fetched', async () => {
        const s = setup();
        for (const bad of ['app/../x', 'app\\x', 'app/NUL.txt', 'app/x.', 'app/a:b', 'C:/x']) {
            const r = testerRelease('2.4.0');
            const files = [
                ...(r.fields.files as Array<{ path: string }>),
                { path: bad, size: 1, sha256: 'e'.repeat(64) },
            ];
            s.publish({ ...r, manifest: manifestBytes({ ...r.fields, files }) });
            s.net.requests.length = 0;
            const updater = s.make();
            updater.setOn(true);
            await updater.checkNow();
            expect({ bad, status: updater.view().status }).toEqual({
                bad,
                status: { kind: 'refused', reason: 'manifest-invalid' },
            });
            expect(s.net.requests.some(isZip)).toBe(false);
        }
    });

    it('UPDATES-11: two paths that differ only in letter case are refused', async () => {
        const s = setup();
        const r = testerRelease('2.4.0', { files: { 'app/a.txt': 'a', 'app/A.txt': 'b' } });
        s.publish(r);
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-invalid' });
    });

    it('PLUGINS-71: a manifest that names plugins is refused, and the zip is never fetched', async () => {
        const s = setup();
        const r = testerRelease('2.4.0');
        const fields = {
            ...r.fields,
            plugins: [{ id: 'demo', version: '1.0.0', sha256: 'b'.repeat(64) }],
        };
        s.publish({ ...r, manifest: manifestBytes(fields) });
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-invalid' });
        expect(s.zipFetches).toEqual([]);
    });

    it('UPDATES-11: a staged build is replaced only by a newer one, and the same one isn’t downloaded again', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await updater.checkNow();
        s.net.requests.length = 0;
        await updater.checkNow();
        expect(s.net.requests.some(isZip)).toBe(false);
        s.publish(testerRelease('2.3.5'));
        await updater.checkNow();
        expect(updater.view().status).toMatchObject({ kind: 'ready', version: '2.4.0' });
        s.publish(testerRelease('2.5.0'));
        await updater.checkNow();
        expect(updater.view().status).toMatchObject({ kind: 'ready', version: '2.5.0' });
        expect(fs.readFileSync(path.join(s.updateDir, 'next', 'mabel.mjs'), 'utf8')).toBe(
            '/* Mabel 2.5.0 */\n',
        );
    });

    it('UPDATES-11: a half-written folder left under update/ is removed at the start', () => {
        const s = setup();
        fs.mkdirSync(path.join(s.updateDir, 'incoming-abc'), { recursive: true });
        s.make();
        expect(fs.existsSync(path.join(s.updateDir, 'incoming-abc'))).toBe(false);
    });
});

const OLD_RELEASES = 'https://github.com/mabelguide/mabelguide/releases/';
const MOVED_RELEASES = 'https://github.com/NewOrg/mabel/releases/';
/* a redirect inside GitHub gives the path alone */
const OLD_PATH = new URL(OLD_RELEASES).pathname;
const MOVED_PATH = new URL(MOVED_RELEASES).pathname;

/* The repository moved: every address under the old releases now answers with a redirect to the
 * same path under the new owner's, where what was published is served. */
function moveRepository(s: World) {
    for (const [url, route] of [...s.routes]) {
        if (!url.startsWith(OLD_RELEASES)) continue;
        const moved = MOVED_RELEASES + url.slice(OLD_RELEASES.length);
        const rewritten =
            typeof route === 'object' && 'location' in route && route.location.startsWith(OLD_PATH)
                ? { location: MOVED_PATH + route.location.slice(OLD_PATH.length) }
                : route;
        s.routes.set(moved, rewritten);
        s.routes.set(url, { location: moved });
    }
}

describe('Updater: a moved repository', () => {
    it("UPDATES-29: a release at another owner's address is staged when the signatures hold", async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        moveRepository(s);
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(s.net.requests).toContain(`${MOVED_RELEASES}latest/download/update-manifest.json`);
        expect(updater.view().status.kind).toBe('ready');
        expect(s.staged()).toBe(true);
    });

    it('UPDATES-31: files at the new address signed by another key are refused, and the version stays', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), { manifestKey: s.root });
        moveRepository(s);
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'manifest-signature' });
        expect(updater.view().installed).toBe('2.3.0');
        expect(s.net.requests.some(isZip)).toBe(false);
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-32: an older version at the new address is refused', async () => {
        const s = setup();
        s.publish(testerRelease('2.2.9'));
        moveRepository(s);
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'older-version' });
        expect(s.staged()).toBe(false);
    });
});

describe('Updater: versions and statements', () => {
    it('UPDATES-12: the installed version is up to date; an older one is refused', async () => {
        const s = setup();
        s.publish(testerRelease('2.3.0'));
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'up-to-date' });
        s.publish(testerRelease('2.2.9'));
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'older-version' });
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-12: a staged build at or below the installed version is removed at the start', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await updater.checkNow();
        expect(s.staged()).toBe(true);
        const restarted = new Updater({
            updateDir: s.updateDir,
            installed: '2.4.0',
            rootKey: s.root.publicKey,
            floor: null,
            fetch: s.net.fetch,
            fetchZip: s.net.fetch,
            now: () => s.clock.now,
            isGameRead: () => false,
            restart: () => {},
        });
        expect(s.staged()).toBe(false);
        expect(restarted.view().status).toEqual({ kind: 'up-to-date' });
    });

    describe('the lowest statement this build accepts (UPDATES-35)', () => {
        /* a floor naming some statement of `serial`: not any this world publishes */
        const floorAt = (serial: number) => ({
            serial,
            sha256: sha256Hex(statementFile(serial, newKey().publicKey)),
        });

        it('UPDATES-35: a fresh install is refused a statement below the floor, before the manifest', async () => {
            const s = setup({ floor: floorAt(2) });
            s.publish(testerRelease('2.4.0'), { statement: statementFile(1, s.release.publicKey) });
            const updater = s.make();
            await updater.checkNow();
            expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
            expect(s.net.requests).not.toContain(MANIFEST);
        });

        it('UPDATES-35: at the floor another statement is refused, the pinned one is taken', async () => {
            const world = setup();
            const pinned = statementFile(2, world.release.publicKey);
            const floor = { serial: 2, sha256: sha256Hex(pinned) };
            const s = setup({ floor });
            s.publish(testerRelease('2.4.0'), {
                statement: statementFile(2, world.release.publicKey, '2099-12-30'),
            });
            const refused = s.makeOff();
            await refused.checkNow();
            expect(refused.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });

            const t = setup({ floor });
            /* the world's release key signs the manifest and the pinned statement names it */
            t.publish(testerRelease('2.4.0'), { statement: pinned, manifestKey: world.release });
            const taken = t.make();
            await taken.checkNow();
            expect(taken.view().status.kind).toBe('available');
        });

        it('UPDATES-35: above the floor is taken, and what it raises then outranks the floor, the floor’s own statement too', async () => {
            const world = setup();
            const pinned = statementFile(2, world.release.publicKey);
            const s = setup({ floor: { serial: 2, sha256: sha256Hex(pinned) } });
            s.publish(testerRelease('2.4.0'), { statement: statementFile(3, s.release.publicKey) });
            const updater = s.makeOff();
            await updater.checkNow();
            expect(updater.view().status.kind).toBe('available');
            /* the very statement the floor names, offered after serial 3 was seen: older */
            s.publish(testerRelease('2.4.0'), { statement: pinned, manifestKey: world.release });
            await updater.checkNow();
            expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        });

        it('UPDATES-35: at the floor’s serial the floor’s statement is the one taken, whatever else was seen there', async () => {
            const s = setup();
            const other = statementFile(2, s.release.publicKey, '2099-12-30');
            s.publish(testerRelease('2.4.0'), { statement: other });
            await s.makeOff().checkNow();
            const pinned = statementFile(2, s.release.publicKey);
            const updater = s.makeOff({ serial: 2, sha256: sha256Hex(pinned) });
            s.publish(testerRelease('2.4.0'), { statement: pinned });
            await updater.checkNow();
            expect(updater.view().status.kind).toBe('available');
            s.publish(testerRelease('2.4.0'), { statement: other });
            await updater.checkNow();
            expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        });
    });

    it('UPDATES-13: a lower serial, or another statement at the same serial, is refused', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), { statement: statementFile(2, s.release.publicKey) });
        const updater = s.makeOff();
        await updater.checkNow();
        expect(updater.view().status.kind).toBe('available');
        s.publish(testerRelease('2.4.0'), { statement: statementFile(1, s.release.publicKey) });
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        s.publish(testerRelease('2.4.0'), {
            statement: statementFile(2, s.release.publicKey, '2099-12-30'),
        });
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
    });

    it('PLUGINS-107: the updater reads the shared record, and raises it with the statement it verified', async () => {
        const record = updateStatementRecord(
            path.join(appDir, 'shared'),
            path.join(appDir, 'update'),
        );
        record.raise({ serial: 5, sha256: 'a'.repeat(64) });
        const s = setup({ record });
        s.publish(testerRelease('2.4.0'), { statement: statementFile(3, s.release.publicKey) });
        const updater = s.makeOff();
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(record.current()?.serial).toBe(5);
        s.publish(testerRelease('2.4.0'), { statement: statementFile(6, s.release.publicKey) });
        await updater.checkNow();
        expect(updater.view().status.kind).toBe('available');
        expect(record.current()).toMatchObject({
            serial: 6,
            keyId: keyIdOf(s.release.publicKey),
        });
        /* a statement that takes the key away names none */
        s.publish(testerRelease('2.4.0'), { statement: statementFile(7, null) });
        await updater.checkNow();
        expect(record.current()).toMatchObject({ serial: 7, keyId: null });
    });

    it('UPDATES-13: an expired statement is refused', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), {
            statement: statementFile(1, s.release.publicKey, '2026-12-16'),
        });
        const updater = s.make();
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-expired' });
        expect(s.net.requests).not.toContain(MANIFEST);
    });

    it('UPDATES-13: a statement naming no key refuses before the manifest; a higher serial with a new key works', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'), { statement: statementFile(2, null) });
        const updater = s.makeOff();
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'no-release-key' });
        expect(s.net.requests).not.toContain(MANIFEST);
        /* the old release key still signs, under the revoking serial's predecessor: refused */
        s.publish(testerRelease('2.4.0'), { statement: statementFile(1, s.release.publicKey) });
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        const rotated = newKey();
        s.publish(testerRelease('2.4.0'), {
            statement: statementFile(3, rotated.publicKey),
            manifestKey: rotated,
        });
        await updater.checkNow();
        expect(updater.view().status.kind).toBe('available');
    });
});

describe('Updater: a build holds no plugin (PLUGINS-71)', () => {
    it('PLUGINS-71: a release stages with no yes and no question, whatever plugins the installed build had', async () => {
        const s = setup();
        /* a folder an older build left in app/: the check no longer reads it */
        fs.mkdirSync(path.join(appDir, 'app', 'plugins', 'demo'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'app', 'plugins', 'demo', 'manifest.json'), '{');
        s.publish(testerRelease('2.4.0'));
        const updater = s.make();
        updater.setOn(true);
        await updater.checkNow();
        expect(updater.view().status).toMatchObject({ kind: 'ready', version: '2.4.0' });
        expect(s.staged()).toBe(true);
    });
});

describe('Updater: installing', () => {
    it('UPDATES-23: turning the switch off removes a staged build and its record, and says so', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(s.staged()).toBe(true);
        updater.setOn(false);
        expect(s.staged()).toBe(false);
        expect(fs.existsSync(path.join(s.updateDir, 'next'))).toBe(false);
        const discarded = { kind: 'discarded', version: '2.4.0' };
        expect(updater.view()).toMatchObject({ on: false, status: discarded, staged: null });
        /* the next start finds nothing to install, and still says why */
        const again = s.make();
        expect(again.view()).toMatchObject({ on: false, status: discarded, staged: null });
        expect(fs.readdirSync(s.updateDir)).toEqual(['state.json']);
    });

    it('UPDATES-23: a build in update/next the record doesn’t name goes too', () => {
        const s = setup();
        const updater = s.make();
        updater.setOn(true);
        fs.mkdirSync(path.join(s.updateDir, 'next'), { recursive: true });
        fs.writeFileSync(path.join(s.updateDir, 'next', 'mabel.mjs'), '/* 2.4.0 */\n');
        updater.setOn(false);
        expect(s.staged()).toBe(false);
        expect(updater.view()).toMatchObject({ on: false, status: { kind: 'not-checked' } });
    });

    it('UPDATES-23, 20: a record the disk won’t write after the build went leaves nothing to hand over', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        /* the record's new file can't be made; update/next can still be renamed */
        fs.mkdirSync(path.join(s.updateDir, 'state.json.new'));
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            expect(() => updater.setOn(false)).toThrow(/EISDIR/);
        } finally {
            error.mockRestore();
        }
        expect(s.staged()).toBe(false);
        expect(updater.view()).toMatchObject({
            staged: null,
            status: { kind: 'failed', reason: 'internal' },
        });
        s.game.read = false;
        await updater.tick();
        expect(s.restarts).toEqual([]);
    });

    it('UPDATES-23: a check running when the switch went off downloads no zip and stages nothing', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        const check = updater.checkNow();
        updater.setOn(false);
        await check;
        expect(s.zipFetches).toEqual([]);
        expect(s.staged()).toBe(false);
        expect(updater.view()).toMatchObject({
            on: false,
            status: { kind: 'available', version: '2.4.0' },
            staged: null,
        });
    });

    it('UPDATES-23: a zip downloading when the switch went off is staged nothing', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        s.onZip.run = () => updater.setOn(false);
        await updater.checkNow();
        expect(s.zipFetches).not.toEqual([]);
        expect(s.staged()).toBe(false);
        expect(updater.view()).toMatchObject({ on: false, staged: null });
    });

    it('UPDATES-23: a check the switch stopped doesn’t hide that a staged build was discarded', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        s.publish(testerRelease('2.5.0'));
        /* the daily check finds 2.5.0, and the switch goes off while its zip downloads */
        s.zipFetches.length = 0;
        s.onZip.run = () => updater.setOn(false);
        await updater.checkNow();
        expect(s.zipFetches.some(u => u.includes('2.5.0'))).toBe(true);
        expect(s.staged()).toBe(false);
        expect(updater.view().status).toEqual({ kind: 'discarded', version: '2.4.0' });
    });

    it('UPDATES-23: a staged build the disk won’t let go of leaves the switch on, and throws', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        /* only update/next is held (a file open in it); the record can still be written */
        const rename = fs.renameSync;
        const held = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
            if (String(from).endsWith(`${path.sep}next`))
                throw Object.assign(new Error('EBUSY: held'), { code: 'EBUSY' });
            rename(from, to);
        });
        try {
            expect(() => updater.setOn(false)).toThrow(/EBUSY/);
        } finally {
            held.mockRestore();
        }
        expect(updater.view()).toMatchObject({ on: true, staged: { version: '2.4.0' } });
        expect(s.staged()).toBe(true);
        expect(s.make().view()).toMatchObject({ on: true, staged: { version: '2.4.0' } });
    });

    it('UPDATES-23: a discarded build the disk won’t delete yet is out of the launcher’s reach, and goes at the next start', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        const locked = path.join(s.updateDir, 'next', 'locked');
        fs.mkdirSync(locked);
        fs.writeFileSync(path.join(locked, 'held.txt'), 'x');
        fs.chmodSync(locked, 0o500);
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            updater.setOn(false);
            expect(error).toHaveBeenCalled();
        } finally {
            error.mockRestore();
            for (const e of fs.readdirSync(s.updateDir))
                if (fs.existsSync(path.join(s.updateDir, e, 'locked')))
                    fs.chmodSync(path.join(s.updateDir, e, 'locked'), 0o700);
        }
        expect(fs.existsSync(path.join(s.updateDir, 'next'))).toBe(false);
        expect(updater.view()).toMatchObject({ on: false, status: { kind: 'discarded' } });
        expect(fs.readdirSync(s.updateDir).filter(e => e !== 'state.json')).toHaveLength(1);
        s.make();
        expect(fs.readdirSync(s.updateDir)).toEqual(['state.json']);
    });

    it('UPDATES-23: a discarded build still held at the next start doesn’t stop that start', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        const locked = path.join(s.updateDir, 'next', 'locked');
        fs.mkdirSync(locked);
        fs.writeFileSync(path.join(locked, 'held.txt'), 'x');
        fs.chmodSync(locked, 0o500);
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const leftover = () => fs.readdirSync(s.updateDir).find(e => e.startsWith('incoming-'));
        try {
            updater.setOn(false);
            const again = s.make();
            expect(again.view()).toMatchObject({
                on: false,
                status: { kind: 'discarded', version: '2.4.0' },
                staged: null,
            });
            expect(leftover()).toBeDefined();
        } finally {
            error.mockRestore();
            const held = leftover();
            if (held) fs.chmodSync(path.join(s.updateDir, held, 'locked'), 0o700);
        }
        s.make();
        expect(leftover()).toBeUndefined();
    });

    it('UPDATES-15: a staged build installs once no game is being read, and only once by itself', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(s.restarts).toEqual([]);
        s.game.read = false;
        await updater.tick();
        expect(s.restarts).toHaveLength(1);
        /* the launcher couldn't swap: the same version starts again */
        const again = s.make();
        expect(again.view().status).toEqual({ kind: 'install-failed', version: '2.4.0' });
        s.clock.now += CHECK_EVERY_MS;
        await again.tick();
        expect(again.view().status).toEqual({ kind: 'install-failed', version: '2.4.0' });
        expect(s.restarts).toHaveLength(1);
        await again.installNow();
        expect(s.restarts).toHaveLength(2);
    });

    it('UPDATES-15: Install now installs while a game is read, checking and staging first', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const updater = s.make();
        s.game.read = true;
        await updater.installNow();
        expect(s.staged()).toBe(true);
        expect(s.restarts).toHaveLength(1);
    });

    it('UPDATES-15: a version the tester went back from isn’t staged by itself again', async () => {
        const s = setup({ installed: '2.4.0' });
        s.make();
        const back = new Updater({
            updateDir: s.updateDir,
            installed: '2.3.0',
            rootKey: s.root.publicKey,
            floor: null,
            fetch: s.net.fetch,
            fetchZip: s.net.fetch,
            now: () => s.clock.now,
            isGameRead: () => false,
            restart: () => s.restarts.push(0),
        });
        back.setOn(true);
        s.publish(testerRelease('2.4.0'));
        s.clock.now += FIRST_CHECK_AFTER_MS;
        await back.tick();
        expect(back.view().status).toMatchObject({ kind: 'available', version: '2.4.0' });
        expect(s.staged()).toBe(false);
        s.publish(testerRelease('2.4.1'));
        s.clock.now += CHECK_EVERY_MS;
        await back.tick();
        expect(back.view().status).toMatchObject({ kind: 'ready', version: '2.4.1' });
    });
});

describe('Updater: an install that failed stays said (UPDATES-43)', () => {
    const FAILED = { kind: 'install-failed', version: '2.4.0' };

    /* Mabel.cmd couldn't move app aside, so it started the version before, the build still waiting */
    async function afterFailedInstall(on: boolean) {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const updater = s.make();
        updater.setOn(on);
        await updater.installNow();
        expect(s.restarts).toHaveLength(1);
        return { s, again: s.make() };
    }

    it.each([true, false])(
        'UPDATES-43: with the switch %s, the first check, half an hour and Check now leave it said, and hand nothing over',
        async on => {
            const { s, again } = await afterFailedInstall(on);
            expect(again.view()).toMatchObject({ on, status: FAILED });
            await checkAfterStart(s, again);
            expect(again.view().status).toEqual(FAILED);
            for (let minute = 0; minute < 30; minute += 1) {
                s.clock.now += 60_000;
                await again.tick();
            }
            expect(again.view().status).toEqual(FAILED);
            const before = s.net.requests.length;
            await again.checkNow();
            expect(s.net.requests.length).toBeGreaterThan(before);
            expect(again.view().status).toEqual(FAILED);
            expect(s.restarts).toHaveLength(1);
            /* and after another start */
            expect(s.make().view().status).toEqual(FAILED);
        },
    );

    it('UPDATES-43: a check that could not reach GitHub leaves it said too, and is tried again in an hour', async () => {
        const { s, again } = await afterFailedInstall(true);
        s.routes.clear();
        await checkAfterStart(s, again);
        expect(again.view()).toMatchObject({ status: FAILED, checkFailed: 'unreachable' });
        const before = s.net.requests.length;
        s.clock.now += RETRY_FAILED_AFTER_MS;
        await again.tick();
        expect(s.net.requests.length).toBeGreaterThan(before);
        expect(again.view().status).toEqual(FAILED);
    });

    it('UPDATES-43: that release taken back leaves it said; a refusal is said in its place', async () => {
        const { s, again } = await afterFailedInstall(true);
        for (const version of ['2.3.5', '2.3.0']) {
            s.publish(testerRelease(version));
            await again.checkNow();
            expect(again.view().status, version).toEqual(FAILED);
        }
        s.publish(testerRelease('2.2.9'));
        await again.checkNow();
        /* nothing tries that build by itself, so the page isn't told of one that waits for a game */
        expect(again.view()).toMatchObject({
            status: { kind: 'refused', reason: 'older-version' },
            staged: null,
        });
        for (let minute = 0; minute < 30; minute += 1) {
            s.clock.now += 60_000;
            await again.tick();
        }
        expect(s.restarts).toHaveLength(1);
        s.publish(testerRelease('2.4.0'));
        await again.checkNow();
        expect(again.view().status).toEqual(FAILED);
    });

    it('UPDATES-43: with the switch on a newer version replaces it, and installs by itself', async () => {
        const { s, again } = await afterFailedInstall(true);
        s.publish(testerRelease('2.4.1'));
        s.game.read = true;
        await checkAfterStart(s, again);
        expect(again.view().status).toMatchObject({ kind: 'ready', version: '2.4.1' });
        s.game.read = false;
        await again.tick();
        expect(s.restarts).toHaveLength(2);
    });

    it('UPDATES-43: with the switch off a newer version is offered, and Install installs that one', async () => {
        const { s, again } = await afterFailedInstall(false);
        s.publish(testerRelease('2.4.1'));
        await again.checkNow();
        expect(again.view().status).toMatchObject({ kind: 'available', version: '2.4.1' });
        /* not fetched: the older one isn't installed in its place */
        const { routes } = s;
        const kept = new Map(routes);
        routes.clear();
        await again.installNow();
        expect(s.restarts).toHaveLength(1);
        expect(again.view().status).toEqual({ kind: 'failed', reason: 'unreachable' });
        await again.checkNow();
        expect(again.view().status).toEqual(FAILED);
        for (const [url, route] of kept) routes.set(url, route);
        await again.checkNow();
        await again.installNow();
        expect(s.restarts).toHaveLength(2);
        expect(again.view().staged?.version).toBe('2.4.1');
    });

    it('UPDATES-43: Try again clears it while that build goes in, and the version that then runs says nothing of it', async () => {
        const { s, again } = await afterFailedInstall(true);
        await checkAfterStart(s, again);
        await again.installNow();
        expect(s.restarts).toHaveLength(2);
        expect(again.view().status).toMatchObject({ kind: 'ready', version: '2.4.0' });
        /* the launcher put it in place */
        fs.rmSync(path.join(s.updateDir, 'next'), { recursive: true });
        const installed = s.make(null, '2.4.0');
        expect(installed.view()).toMatchObject({ status: { kind: 'up-to-date' }, staged: null });
        await checkAfterStart(s, installed);
        expect(installed.view().status).toEqual({ kind: 'up-to-date' });
    });

    it('UPDATES-43: Try again that the disk refuses says why', async () => {
        const { s: world, again } = await afterFailedInstall(false);
        fs.chmodSync(world.updateDir, 0o500);
        try {
            await expect(again.installNow()).rejects.toThrow();
        } finally {
            fs.chmodSync(world.updateDir, 0o700);
        }
        expect(again.view().status).toEqual({ kind: 'failed', reason: 'disk' });
    });

    it('UPDATES-43: Try again at once, before any check, says that it goes in, and fetches nothing', async () => {
        const { s: world, again } = await afterFailedInstall(false);
        world.net.requests.length = 0;
        await again.installNow();
        expect(again.view()).toMatchObject({
            status: { kind: 'ready', version: '2.4.0' },
            staged: { version: '2.4.0' },
        });
        expect(world.net.requests).toEqual([]);
    });

    it('UPDATES-43: the switch turned off discards that build, and says so', async () => {
        const { s, again } = await afterFailedInstall(true);
        await checkAfterStart(s, again);
        again.setOn(false);
        expect(again.view().status).toEqual({ kind: 'discarded', version: '2.4.0' });
        expect(s.staged()).toBe(false);
    });
});

describe('Updater: going back, and checks that overlap', () => {
    it('UPDATES-15: a build that was put in place but never ran, then went back from, isn’t staged by itself again', async () => {
        const s = setup();
        const updater = switchedOn(s);
        await checkAfterStart(s, updater);
        expect(s.restarts).toHaveLength(1);
        /* the launcher swapped it in; it crashed before it recorded itself; the tester went back */
        fs.rmSync(path.join(s.updateDir, 'next'), { recursive: true });
        const back = s.make();
        expect(back.view().staged).toBeNull();
        s.clock.now += FIRST_CHECK_AFTER_MS;
        await back.tick();
        expect(back.view().status).toMatchObject({ kind: 'available', version: '2.4.0' });
        expect(s.staged()).toBe(false);
        await back.installNow();
        expect(s.staged()).toBe(true);
    });

    it('UPDATES-08: a staged build is still shown after a later check fails', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await updater.checkNow();
        s.routes.clear();
        await updater.checkNow();
        expect(updater.view()).toMatchObject({
            status: { kind: 'failed', reason: 'unreachable' },
            staged: { version: '2.4.0', notes: 'What changed in 2.4.0.' },
        });
    });

    it('UPDATES-19: a check that fails inside Mabel says so, not "the disk"', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.onZip.run = () => {
            throw new TypeError('a bug inside Mabel');
        };
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'failed', reason: 'internal' });
    });

    it('UPDATES-20: a disk that refuses the write still ends the check, as a disk failure', async () => {
        const s = setup();
        const updater = switchedOn(s);
        fs.chmodSync(s.updateDir, 0o500);
        try {
            await updater.checkNow();
        } finally {
            fs.chmodSync(s.updateDir, 0o700);
        }
        expect(updater?.view().status).toEqual({ kind: 'failed', reason: 'disk' });
        expect(updater.view().lastCheckAt).toBe(s.clock.now);
    });
});

describe('Updater: what is new in the version that runs', () => {
    it('UPDATES-39: the update it installed has its notes after the restart, in a file of their own', async () => {
        const s = setup();
        s.publish(testerRelease('2.4.0'));
        const before = s.make();
        await before.checkNow();
        expect(before.view()).not.toHaveProperty('installedNotes');
        expect(s.make(null, '2.4.0').view().installedNotes).toBe('What changed in 2.4.0.');
        const state = fs.readFileSync(path.join(s.updateDir, 'state.json'), 'utf8');
        expect(Object.keys(JSON.parse(state) as object).sort()).toEqual(
            Object.keys(FIRST_STATE).sort(),
        );
    });

    it('UPDATES-39: an install by Setup.exe has them once it has looked, and an older release leaves them', async () => {
        const s = setup();
        s.publish(testerRelease('2.3.0'));
        const updater = s.make();
        expect(updater.view()).not.toHaveProperty('installedNotes');
        await updater.checkNow();
        expect(updater.view().installedNotes).toBe('What changed in 2.3.0.');
        s.publish(testerRelease('2.2.0'));
        await updater.checkNow();
        expect(s.make().view().installedNotes).toBe('What changed in 2.3.0.');
    });
});

describe('Updater: its saved state', () => {
    it('UPDATES-20: a state file that can’t be read refuses everything and says so; none is the first start', async () => {
        const s = setup();
        expect(s.make().view().on).toBe(true);
        fs.writeFileSync(path.join(s.updateDir, 'state.json'), '{"format":1,');
        const updater = s.make();
        expect(updater.view()).toMatchObject({ on: false, status: { kind: 'state-unreadable' } });
        expect(() => updater.setOn(true)).toThrow(/can't be read/);
        await expect(updater.checkNow()).rejects.toThrow(/can't be read/);
        expect(fs.readFileSync(path.join(s.updateDir, 'state.json'), 'utf8')).toBe('{"format":1,');
        expect(s.net.requests).toEqual([]);
    });

    it('UPDATES-20: a record that can’t be read drops the build waiting in update/next, which the launcher would swap in', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(s.staged()).toBe(true);
        fs.writeFileSync(path.join(s.updateDir, 'state.json'), '{"format":1,');
        const again = s.make();
        expect(again.view()).toMatchObject({ status: { kind: 'state-unreadable' }, staged: null });
        expect(s.staged()).toBe(false);
    });

    it('UPDATES-20: a hand-over whose record can’t be written restarts nothing and says so', async () => {
        const s = setup();
        const updater = switchedOn(s);
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(updater.view().status.kind).toBe('ready');
        fs.chmodSync(s.updateDir, 0o500);
        try {
            await expect(updater.installNow()).rejects.toThrow();
        } finally {
            fs.chmodSync(s.updateDir, 0o700);
        }
        expect(s.restarts).toEqual([]);
        expect(updater.view().status).toEqual({ kind: 'failed', reason: 'disk' });
    });

    it('UPDATES-20: a disk that refuses the record at the start leaves Mabel starting, the failure said', () => {
        const s = setup();
        s.make();
        fs.chmodSync(s.updateDir, 0o500);
        let updater: Updater | undefined;
        try {
            updater = s.make();
        } finally {
            fs.chmodSync(s.updateDir, 0o700);
        }
        expect(updater?.view().status).toEqual({ kind: 'failed', reason: 'disk' });
    });

    it('UPDATES-20: the state is written whole, through a new file', () => {
        const s = setup();
        const rename = vi.spyOn(fs, 'renameSync');
        s.make().setOn(true);
        expect(rename).toHaveBeenCalledWith(
            path.join(s.updateDir, 'state.json.new'),
            path.join(s.updateDir, 'state.json'),
        );
        rename.mockRestore();
        expect(fs.readdirSync(s.updateDir)).toEqual(['state.json']);
        expect(s.make().view().on).toBe(true);
    });
});

describe('Updater: a build the launcher put back (UPDATES-25, 26)', () => {
    /* what Mabel.cmd leaves after putting back the build it swapped in (UPDATES-21) */
    function launcherPutBack(s: World) {
        fs.rmSync(path.join(s.updateDir, 'next'), { recursive: true, force: true });
        fs.mkdirSync(path.join(s.updateDir, 'failed'));
        fs.writeFileSync(path.join(s.updateDir, 'failed', 'mabel.mjs'), '/* 2.4.0 */\n');
        fs.writeFileSync(path.join(s.updateDir, 'put-back'), '');
    }
    const left = (s: World) =>
        ['put-back', 'failed'].filter(e => fs.existsSync(path.join(s.updateDir, e)));

    it('UPDATES-25, 26: one that crashed before it recorded itself is named, held from the daily check, and said until a newer one', async () => {
        const s = setup();
        const updater = switchedOn(s);
        await checkAfterStart(s, updater);
        expect(s.restarts).toHaveLength(1);
        launcherPutBack(s);
        const back = s.make();
        expect(back.view()).toMatchObject({
            on: true,
            status: { kind: 'put-back', version: '2.4.0' },
            staged: null,
        });
        expect(left(s)).toEqual([]);
        await checkAfterStart(s, back);
        await back.checkNow();
        expect(back.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
        expect(s.staged()).toBe(false);
        expect(s.restarts).toHaveLength(1);
        for (let minute = 0; minute < 30; minute += 1) {
            s.clock.now += 60_000;
            await back.tick();
        }
        expect(back.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
        /* a later start still holds it, though the note is gone */
        const later = s.make();
        await checkAfterStart(s, later);
        expect(later.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
        expect(s.staged()).toBe(false);
        s.publish(testerRelease('2.4.1'));
        await later.checkNow();
        expect(later.view().status).toMatchObject({ kind: 'ready', version: '2.4.1' });
    });

    it('UPDATES-25: one that recorded itself before it stopped answering is named from the newest version run', async () => {
        const s = setup({ installed: '2.4.0' });
        s.make();
        launcherPutBack(s);
        const back = new Updater({
            updateDir: s.updateDir,
            installed: '2.3.0',
            rootKey: s.root.publicKey,
            floor: null,
            fetch: s.net.fetch,
            fetchZip: s.net.fetch,
            now: () => s.clock.now,
            isGameRead: () => false,
            restart: () => s.restarts.push(0),
        });
        expect(back.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
        back.setOn(true);
        s.publish(testerRelease('2.4.0'));
        s.clock.now += FIRST_CHECK_AFTER_MS;
        await back.tick();
        expect(s.staged()).toBe(false);
        expect(s.restarts).toEqual([]);
    });

    it('UPDATES-25: one the launcher swapped in at a start, never handed over, is held too', async () => {
        const s = setup();
        const updater = switchedOn(s);
        /* staged while a game was read, then Mabel quit: the next start swaps it in */
        s.game.read = true;
        await checkAfterStart(s, updater);
        expect(s.restarts).toEqual([]);
        launcherPutBack(s);
        const back = s.make();
        expect(back.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
        s.game.read = false;
        await checkAfterStart(s, back);
        expect(s.staged()).toBe(false);
        expect(s.restarts).toEqual([]);
    });

    it('UPDATES-25: Install now still installs the version put back', async () => {
        const s = setup();
        const updater = switchedOn(s);
        await checkAfterStart(s, updater);
        launcherPutBack(s);
        const back = s.make();
        await back.installNow();
        expect(s.staged()).toBe(true);
        expect(s.restarts).toHaveLength(2);
    });

    it('UPDATES-25, 26: with no version the record names, the switch goes off and says so', () => {
        const s = setup();
        const first = s.make();
        first.setOn(true);
        launcherPutBack(s);
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const back = s.make();
            expect(back.view()).toMatchObject({
                on: false,
                status: { kind: 'put-back', version: null },
            });
        } finally {
            error.mockRestore();
        }
        expect(left(s)).toEqual([]);
    });

    it('UPDATES-25: a record the disk won’t write keeps the launcher’s note for the next start', () => {
        const s = setup();
        switchedOn(s);
        launcherPutBack(s);
        fs.mkdirSync(path.join(s.updateDir, 'state.json.new'));
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const back = s.make();
            expect(back.view().status).toMatchObject({ kind: 'failed' });
        } finally {
            error.mockRestore();
        }
        expect(left(s)).toEqual(['put-back', 'failed']);
        fs.rmdirSync(path.join(s.updateDir, 'state.json.new'));
        const again = s.make();
        expect(left(s)).toEqual([]);
        expect(again.view().status.kind).toBe('put-back');
    });

    it('UPDATES-25: a start with no note says nothing of a put back, and removes a build left in update\\failed', () => {
        const s = setup();
        s.make();
        fs.mkdirSync(path.join(s.updateDir, 'failed'));
        const again = s.make();
        expect(again.view().status).toEqual({ kind: 'not-checked' });
        expect(left(s)).toEqual([]);
    });

    /* a record as a start finds it, with the launcher's note beside it */
    function recordWithNote(s: World, record: Partial<typeof FIRST_STATE>) {
        writeUpdateState(s.updateDir, { ...FIRST_STATE, ...record });
        fs.writeFileSync(path.join(s.updateDir, 'put-back'), '');
    }
    const staged = (version: string) => ({
        version,
        manifestSha256: 'a'.repeat(64),
        notes: 'Notes.',
    });

    it('UPDATES-25: a hold above the newest version run survives the starts after it', async () => {
        const s = setup();
        recordWithNote(s, {
            on: true,
            newestRun: '2.4.0',
            holdThrough: '2.4.0',
            staged: staged('2.5.0'),
            handedOver: 'a'.repeat(64),
        });
        expect(s.make().view().status).toEqual({ kind: 'put-back', version: '2.5.0' });
        s.publish(testerRelease('2.5.0'));
        const later = s.make();
        await checkAfterStart(s, later);
        expect(later.view().status).toEqual({ kind: 'put-back', version: '2.5.0' });
        expect(s.staged()).toBe(false);
        expect(s.restarts).toEqual([]);
    });

    it('UPDATES-25: the staged build is named, not a newer version that ran here before', () => {
        const s = setup();
        recordWithNote(s, {
            on: true,
            newestRun: '2.6.0',
            staged: staged('2.4.0'),
            handedOver: 'a'.repeat(64),
        });
        expect(s.make().view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
    });

    it('UPDATES-25: a note the last start couldn’t remove is recorded once, keeping the version and the switch', () => {
        const s = setup();
        recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        /* a note the disk won't remove: a folder with a file in it */
        fs.rmSync(path.join(s.updateDir, 'put-back'));
        fs.mkdirSync(path.join(s.updateDir, 'put-back'));
        fs.writeFileSync(path.join(s.updateDir, 'put-back', 'held'), '');
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            expect(s.make().view()).toMatchObject({
                on: true,
                status: { kind: 'put-back', version: '2.4.0' },
            });
            expect(s.make().view()).toMatchObject({
                on: true,
                status: { kind: 'put-back', version: '2.4.0' },
            });
        } finally {
            error.mockRestore();
        }
    });

    it('UPDATES-26: the daily check finding that version, an older one or the installed one keeps it said, and so does a look with the switch off', async () => {
        const s = setup();
        recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        const back = s.make();
        const putBack = { kind: 'put-back', version: '2.4.0' };
        for (const version of ['2.4.0', '2.3.5', '2.3.0']) {
            s.publish(testerRelease(version));
            await back.checkNow();
            expect(back.view().status, version).toEqual(putBack);
        }

        const t = setup();
        recordWithNote(t, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        const off = t.make();
        off.setOn(false);
        t.publish(testerRelease('2.4.0'));
        await off.checkNow();
        expect(off.view().status).toEqual(putBack);
        /* switched on again it is still said, never "available" with nothing to press */
        off.setOn(true);
        await checkAfterStart(t, off);
        expect(off.view().status).toEqual(putBack);
        t.publish(testerRelease('2.4.1'));
        off.setOn(false);
        await off.checkNow();
        expect(off.view().status).toMatchObject({ kind: 'available', version: '2.4.1' });
    });

    it.each([true, false])(
        'UPDATES-26: a check that cannot reach GitHub leaves it said, with the failure beside it, and tries again in an hour (switch on: %s)',
        async on => {
            const s = setup();
            recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
            const back = s.make();
            const putBack = { kind: 'put-back', version: '2.4.0' };
            if (!on) back.setOn(false);
            expect(back.view()).not.toHaveProperty('checkFailed');
            s.routes.clear();
            await back.checkNow();
            expect(back.view()).toMatchObject({ status: putBack, checkFailed: 'unreachable' });
            /* a start meanwhile, still offline */
            const later = s.make();
            expect(later.view().status).toEqual(putBack);
            s.clock.now += FIRST_CHECK_AFTER_MS;
            await later.tick();
            expect(later.view().status).toEqual(putBack);
            /* back online: the hourly try where the switch is on, Check now where it is off */
            s.publish(testerRelease('2.4.0'));
            const before = later.view().lastCheckAt;
            s.clock.now += RETRY_FAILED_AFTER_MS;
            await later.tick();
            expect(later.view().lastCheckAt !== before).toBe(on);
            await later.checkNow();
            expect(later.view().status).toEqual(putBack);
            expect(later.view()).not.toHaveProperty('checkFailed');
            expect(s.staged()).toBe(false);
            await later.installNow();
            expect(s.staged()).toBe(true);
        },
    );

    it('UPDATES-26: a refusal is said in its place, until the next good check says it again', async () => {
        const s = setup();
        recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        const back = s.make();
        s.publish(testerRelease('2.2.0'));
        await back.checkNow();
        expect(back.view().status).toEqual({ kind: 'refused', reason: 'older-version' });
        s.publish(testerRelease('2.4.0'));
        await back.checkNow();
        expect(back.view().status).toEqual({ kind: 'put-back', version: '2.4.0' });
    });

    it('UPDATES-26: Try again offline says why nothing came, and Try again stays', async () => {
        const s = setup();
        recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        const back = s.make();
        s.routes.clear();
        await back.installNow();
        expect(back.view()).toMatchObject({
            status: { kind: 'put-back', version: '2.4.0' },
            checkFailed: 'unreachable',
        });
        expect(s.restarts).toEqual([]);
    });

    it('UPDATES-26: that version or a newer one installed by hand clears it, offline too', () => {
        const s = setup();
        recordWithNote(s, { on: true, staged: staged('2.4.0'), handedOver: 'a'.repeat(64) });
        expect(s.make().view().status.kind).toBe('put-back');
        const byHand = new Updater({
            updateDir: s.updateDir,
            installed: '2.4.1',
            rootKey: s.root.publicKey,
            floor: null,
            fetch: s.net.fetch,
            fetchZip: s.net.fetch,
            now: () => s.clock.now,
            isGameRead: () => false,
            restart: () => s.restarts.push(0),
        });
        expect(byHand.view().status).toEqual({ kind: 'not-checked' });
    });

    it('UPDATES-25: with no version to name, a build left in update/next goes too, and turning the switch on again clears the words', () => {
        const s = setup();
        recordWithNote(s, { on: true });
        fs.mkdirSync(path.join(s.updateDir, 'next'));
        fs.writeFileSync(path.join(s.updateDir, 'next', 'mabel.mjs'), '/* unrecorded */\n');
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const back = s.make();
            expect(back.view()).toMatchObject({
                on: false,
                status: { kind: 'put-back', version: null },
            });
            expect(s.staged()).toBe(false);
            back.setOn(true);
            expect(back.view()).toMatchObject({ on: true, status: { kind: 'not-checked' } });
        } finally {
            error.mockRestore();
        }
    });
});

describe('Updater: what is under way, and what is gone', () => {
    /* a 2.4.0 staged and waiting for a game to end */
    async function stagedWorld() {
        const world = setup();
        world.game.read = true;
        const updater = switchedOn(world);
        await checkAfterStart(world, updater);
        expect(updater.view().status.kind).toBe('ready');
        return { world, updater };
    }

    it('UPDATES-09: a check under way is said, and Install now during one still installs', async () => {
        const world = setup();
        world.publish(testerRelease('2.4.0'));
        const updater = world.makeOff();
        const looking = updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'checking' });
        /* the look stages nothing, so Install now needs a check of its own */
        await updater.installNow();
        await looking;
        expect(world.restarts).toHaveLength(1);
        expect(world.staged()).toBe(true);
    });

    it('UPDATES-15: a yes to a release installs that one, and no other', async () => {
        const world = setup();
        const release = testerRelease('2.4.0');
        world.publish(release);
        const updater = world.makeOff();
        await updater.accept('0'.repeat(64));
        expect(world.restarts).toEqual([]);
        await updater.accept(sha256Hex(release.manifest));
        expect(world.restarts).toHaveLength(1);
        /* nothing newer to say yes to */
        const upToDate = setup({ installed: '2.4.0' });
        upToDate.publish(release);
        await upToDate.make().accept(sha256Hex(release.manifest));
        expect(upToDate.restarts).toEqual([]);
    });

    it('UPDATES-11: a staged build whose folder is gone is no longer ready, and is fetched again', async () => {
        const { world } = await stagedWorld();
        fs.rmSync(path.join(world.updateDir, 'next'), { recursive: true });
        const again = world.make();
        expect(again.view()).toMatchObject({ status: { kind: 'not-checked' }, staged: null });
        /* it was never handed over, so nobody went back from it */
        await checkAfterStart(world, again);
        expect(world.staged()).toBe(true);
    });

    it('UPDATES-08: a check that failed stays said after a start that finds the staged build gone', async () => {
        const { world, updater } = await stagedWorld();
        world.routes.clear();
        await updater.checkNow();
        fs.rmSync(path.join(world.updateDir, 'next'), { recursive: true });
        const { status, ...view } = world.make().view();
        expect(status).toEqual({ kind: 'failed', reason: 'unreachable' });
        /* said once: the second line is for a version put back or one that failed to go in */
        expect(view).not.toHaveProperty('checkFailed');
    });

    it('UPDATES-12: a newer version installed by hand drops the staged one, and isn’t called up to date unasked', async () => {
        const { world } = await stagedWorld();
        expect(world.make(null, '2.5.0').view()).toMatchObject({
            status: { kind: 'not-checked' },
            staged: null,
        });
        expect(world.staged()).toBe(false);
    });

    it('UPDATES-11: the staged version made anew is not fetched again', async () => {
        const { world, updater } = await stagedWorld();
        const release = testerRelease('2.4.0');
        world.zipFetches.length = 0;
        world.publish({
            ...release,
            manifest: manifestBytes({ ...release.fields, notes: 'Again.' }),
        });
        await updater.checkNow();
        expect(updater.view().status.kind).toBe('ready');
        expect(world.zipFetches).toEqual([]);
    });
});
