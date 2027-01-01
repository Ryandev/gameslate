import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packReproducibleTarGz } from '../../../../tools/reproducible-tar.mjs';
import type { MabelDaemon } from '../server.js';
import { pluginUpdatesPart } from '../install/update-switch.js';
import { linuxRelease, publishLinuxRelease } from '../testing/linux-release.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { routeServer } from '../testing/route-server.js';
import { newKey } from '../testing/tester-release.js';
import { KeptNotes } from './kept-notes.js';
import { startUpdates } from './start-updates.js';
import { updateStatementRecord } from './statement-record.js';
import { FIRST_CHECK_AFTER_MS } from './updater.js';
import { UpdateRoutes } from './update-routes.js';

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-start-updates-'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

/* an install of 2.6.0 in `dir`, with what shows that it updates itself unless `without` says */
function setup(without: 'versionFile' | 'unitFile' | 'requestDir' | null = null) {
    const ownUpdater = {
        versionFile: path.join(dir, '.mabel-version'),
        unitFile: path.join(dir, 'mabel-update.path'),
        updateDir: path.join(dir, 'update'),
        requestDir: without === 'requestDir' ? null : path.join(dir, 'run'),
    };
    fs.mkdirSync(path.join(dir, 'run'));
    if (without !== 'versionFile') fs.writeFileSync(ownUpdater.versionFile, '2.6.0\n');
    if (without !== 'unitFile') fs.writeFileSync(ownUpdater.unitFile, '');
    const updatesStartOffFile = path.join(dir, 'updates-start-off');
    const paths = { configDir: path.join(dir, 'config'), ownUpdater, updatesStartOffFile };
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const game: { id: string | null } = { id: null };
    /* a test double: only these members are read */
    const daemon = {
        updates: new UpdateRoutes(null),
        activeGame: () => game.id,
    } as unknown as MabelDaemon;
    const root = newKey();
    const start = (installed = '2.6.0', appDir?: string) =>
        startUpdates(
            {
                build: {
                    appDir,
                    installed,
                    rootKey: root.publicKey,
                    floor: null,
                    record: updateStatementRecord(dir),
                    notes: new KeptNotes(dir),
                },
                paths,
            },
            daemon,
            () => net.fetch,
            () => Promise.resolve(),
        );
    return { daemon, game, net, paths, root, routes, start };
}

/* one press on Mabel's page, answered by the daemon's own routes */
async function press(
    daemon: MabelDaemon,
    route: string,
    body: string,
): Promise<{ status: number; body: unknown }> {
    const server = routeServer(daemon.updates.routes());
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('not listening');
    try {
        const url = `http://127.0.0.1:${address.port}${route}`;
        const answer = await fetch(url, { method: 'POST', body });
        return { status: answer.status, body: await answer.json() };
    } finally {
        server.close();
    }
}

describe('startUpdates', () => {
    it('LINUXINSTALL-74, UPDATES-36: the one switch and Check now reach the plugins too', async () => {
        const s = setup();
        const asked: string[] = [];
        s.daemon.updates.plugins = {
            on: () => false,
            setOn: on => asked.push(`plugins ${on ? 'on' : 'off'}`),
            checkNow: () => {
                asked.push('plugins checked');
                return Promise.resolve();
            },
            record: () => ({ lastCheckAt: 5, lastSuccessAt: 4, failure: 'unreachable' }),
        };
        for (const timer of s.start()) clearInterval(timer);
        expect(s.daemon.updates.view()).toMatchObject({
            updater: true,
            on: true,
            plugins: { on: false, lastCheckAt: 5, lastSuccessAt: 4, failure: 'unreachable' },
        });
        expect(await press(s.daemon, '/api/updates/switch', '{"on":false}')).toMatchObject({
            status: 200,
        });
        expect(s.daemon.updates.view()).toMatchObject({ on: false });
        expect(await press(s.daemon, '/api/updates/check', '{}')).toMatchObject({
            status: 200,
        });
        expect(asked).toEqual(['plugins off', 'plugins checked']);
        await vi.waitFor(() =>
            expect(s.daemon.updates.view()).toMatchObject({
                status: { kind: 'failed', reason: 'unreachable' },
            }),
        );
    });

    it('LINUXINSTALL-74: an install with the version record and the unit updates itself: looked at each minute', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date', 'performance'] });
        const s = setup();
        const release = linuxRelease({ dir, pack: packReproducibleTarGz }, '2.7.0', { file: 'x' });
        publishLinuxRelease(s.routes, release, { root: s.root, release: newKey() });
        s.game.id = 'a-game';
        const timers = s.start();
        expect(timers).toHaveLength(1);
        const view = () => s.daemon.updates.view();
        expect(view()).toMatchObject({ updater: true, installed: '2.6.0', on: true });
        vi.advanceTimersByTime(FIRST_CHECK_AFTER_MS);
        await vi.waitFor(() =>
            expect(view()).toMatchObject({
                status: { kind: 'available', version: '2.7.0' },
                linux: { request: { kind: 'after-game', version: '2.7.0' } },
            }),
        );
        for (const timer of timers) clearInterval(timer);
    });

    it('LINUXINSTALL-74: an Install now that can’t leave its request says that, not the switch’s words', async () => {
        const s = setup();
        for (const timer of s.start()) clearInterval(timer);
        fs.rmSync(path.join(dir, 'run'), { recursive: true });
        expect(await press(s.daemon, '/api/updates/install', '{}')).toEqual({
            status: 500,
            body: { error: "the install couldn't be asked for" },
        });
    });

    it('UPDATES-08: on Windows too it starts on, or off when Setup was told so; a saved answer wins over both', () => {
        const s = setup();
        const isOn = () => {
            for (const timer of s.start('2.6.0', dir)) clearInterval(timer);
            const view = s.daemon.updates.view();
            return view.updater && view.on;
        };
        const forget = () => fs.rmSync(path.join(dir, 'update'), { recursive: true });
        expect(isOn()).toBe(true);
        fs.writeFileSync(s.paths.updatesStartOffFile, '');
        expect(isOn()).toBe(true);
        forget();
        expect(isOn()).toBe(false);
        fs.rmSync(s.paths.updatesStartOffFile);
        expect(isOn()).toBe(false);
    });

    describe.each(['Windows', 'Linux'])('what both switches start as on %s', system => {
        /* Mabel as the daemon wires it: the plugins' switch first, then its own updater */
        const startBoth = (s: ReturnType<typeof setup>) => {
            const from = { ...s.paths };
            const updaterOn = () => s.daemon.updates.updaterOn();
            s.daemon.updates.plugins = pluginUpdatesPart({
                from,
                updaterOn,
                checkNow: () => Promise.resolve(),
                record: {
                    read: () => ({ lastCheckAt: null, lastSuccessAt: null, lastFailure: null }),
                },
            });
            const appDir = system === 'Windows' ? dir : undefined;
            for (const timer of s.start('2.6.0', appDir)) clearInterval(timer);
            const view = s.daemon.updates.view();
            return { mabel: view.updater && view.on, plugins: view.plugins.on };
        };
        const savedYes = (s: ReturnType<typeof setup>) => {
            fs.mkdirSync(s.paths.configDir, { recursive: true });
            const file = path.join(s.paths.configDir, 'config.json');
            fs.writeFileSync(file, '{"checkForPluginUpdates":true}');
        };

        it('UPDATES-08: both halves start off', () => {
            const s = setup();
            fs.writeFileSync(s.paths.updatesStartOffFile, '');
            expect(startBoth(s)).toEqual({ mabel: false, plugins: false });
        });

        it('UPDATES-08: without the file both start on', () => {
            expect(startBoth(setup())).toEqual({ mabel: true, plugins: true });
        });

        it("UPDATES-08: an earlier install's yes for the plugins does not win, at later starts neither, until Settings is changed", async () => {
            const s = setup();
            fs.writeFileSync(s.paths.updatesStartOffFile, '');
            savedYes(s);
            expect(startBoth(s)).toEqual({ mabel: false, plugins: false });
            expect(startBoth(s)).toEqual({ mabel: false, plugins: false });
            await press(s.daemon, '/api/updates/switch', '{"on":true}');
            expect(startBoth(s)).toEqual({ mabel: true, plugins: true });
            await press(s.daemon, '/api/updates/switch', '{"on":false}');
            expect(startBoth(s)).toEqual({ mabel: false, plugins: false });
        });

        it("UPDATES-08: the plugins' saved no, from before this install had an updater, is Mabel's too, until Settings is changed", async () => {
            const s = setup();
            fs.mkdirSync(s.paths.configDir, { recursive: true });
            const file = path.join(s.paths.configDir, 'config.json');
            fs.writeFileSync(file, '{"checkForPluginUpdates":false}');
            expect(startBoth(s)).toEqual({ mabel: false, plugins: false });
            await press(s.daemon, '/api/updates/switch', '{"on":true}');
            expect(startBoth(s)).toEqual({ mabel: true, plugins: true });
        });

        it('UPDATES-36: a record of its own that can’t be read turns nothing on', () => {
            const s = setup();
            const [folder, name] =
                system === 'Windows'
                    ? [path.join(dir, 'update'), 'state.json']
                    : [s.paths.configDir, 'updates.json'];
            fs.mkdirSync(folder, { recursive: true });
            fs.writeFileSync(path.join(folder, name), '{');
            expect(startBoth(s).plugins).toBe(false);
            /* a yes that was saved stands, but not where the install said "off" */
            savedYes(s);
            expect(startBoth(s).plugins).toBe(true);
            fs.writeFileSync(s.paths.updatesStartOffFile, '');
            expect(startBoth(s).plugins).toBe(false);
        });
    });

    describe('LINUXINSTALL-73: an install run again with --no-updates', () => {
        const LOOKS = {
            format: 1,
            on: true,
            startOffObeyed: null,
            lastCheckAt: 5,
            outcome: { kind: 'up-to-date' },
        };
        /* both were turned on in Settings, and an uninstall left the settings folder */
        const withSavedYes = () => {
            const s = setup();
            const config = path.join(s.paths.configDir, 'config.json');
            const looks = path.join(s.paths.configDir, 'updates.json');
            fs.mkdirSync(s.paths.configDir);
            fs.writeFileSync(config, '{"lanAccess":true,"checkForPluginUpdates":true}');
            fs.writeFileSync(looks, JSON.stringify(LOOKS));
            const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
            const startPc = () => {
                s.daemon.updates.plugins = pluginUpdatesPart({
                    from: s.paths,
                    updaterOn: () => s.daemon.updates.updaterOn(),
                    checkNow: () => Promise.resolve(),
                    record: {
                        read: () => ({ lastCheckAt: null, lastSuccessAt: null, lastFailure: null }),
                    },
                });
                for (const timer of s.start()) clearInterval(timer);
                const view = s.daemon.updates.view();
                return { mabel: view.updater && view.on, plugins: view.plugins.on };
            };
            /* as the installer leaves one: new, with the time it was made */
            const leaveFile = (at: Date) => {
                fs.writeFileSync(s.paths.updatesStartOffFile, '');
                fs.utimesSync(s.paths.updatesStartOffFile, at, at);
            };
            return { ...s, config, looks, read, startPc, leaveFile };
        };
        const BOTH_ON = { mabel: true, plugins: true };
        const BOTH_OFF = { mabel: false, plugins: false };

        it('goes before an older saved yes, once, and keeps what else is saved', () => {
            const s = withSavedYes();
            expect(s.startPc()).toEqual(BOTH_ON);
            const made = new Date('2027-01-05T12:00:00Z');
            s.leaveFile(made);
            expect(s.startPc()).toEqual(BOTH_OFF);
            expect(s.read(s.looks)).toEqual({
                ...LOOKS,
                on: false,
                startOffObeyed: made.getTime(),
            });
            expect(s.read(s.config)).toEqual({ lanAccess: true, checkForPluginUpdates: false });
            /* saved, so it holds after the file went with an uninstall */
            fs.rmSync(s.paths.updatesStartOffFile);
            expect(s.startPc()).toEqual(BOTH_OFF);
        });

        it('a press in Settings after it wins, at every later start, until it is given again', async () => {
            const s = withSavedYes();
            s.leaveFile(new Date('2027-01-05T12:00:00Z'));
            expect(s.startPc()).toEqual(BOTH_OFF);
            await press(s.daemon, '/api/updates/switch', '{"on":true}');
            expect(s.startPc()).toEqual(BOTH_ON);
            expect(s.startPc()).toEqual(BOTH_ON);
            /* a clock that was set back in between: only another time counts, not a later one */
            s.leaveFile(new Date('2026-06-01T12:00:00Z'));
            expect(s.startPc()).toEqual(BOTH_OFF);
        });

        it('one that can’t be saved holds for this run, and a press after it is kept', async () => {
            const s = withSavedYes();
            s.leaveFile(new Date('2027-01-05T12:00:00Z'));
            /* nothing can be written over a folder */
            const temp = `${s.looks}.new`;
            fs.mkdirSync(temp);
            expect(s.startPc()).toEqual(BOTH_OFF);
            expect(s.read(s.looks)).toEqual(LOOKS);
            fs.rmdirSync(temp);
            await press(s.daemon, '/api/updates/switch', '{"on":true}');
            expect(s.startPc()).toEqual(BOTH_ON);
        });

        it('a file that can’t be looked at is said, and turns nothing on', () => {
            const s = withSavedYes();
            /* a file under a name too long for the disk: looking at it is an error, not "none there" */
            s.paths.updatesStartOffFile = path.join(dir, 'x'.repeat(300));
            expect(s.startPc()).toEqual(BOTH_ON);
            expect(s.read(s.looks)).toEqual(LOOKS);
            fs.rmSync(s.looks);
            fs.rmSync(s.config);
            expect(s.startPc()).toEqual(BOTH_OFF);
            expect(console.error).toHaveBeenCalledWith(
                expect.stringContaining("updates-start-off can't be looked at"),
                expect.any(Error),
            );
        });
    });

    it('LINUXINSTALL-73, 74: its switch starts off when the install was told so', () => {
        const s = setup();
        fs.writeFileSync(s.paths.updatesStartOffFile, '');
        for (const timer of s.start()) clearInterval(timer);
        expect(s.daemon.updates.view()).toMatchObject({ updater: true, on: false });
    });

    it.each(['versionFile', 'unitFile', 'requestDir'] as const)(
        'LINUXINSTALL-74: without its %s there is no updater',
        without => {
            const s = setup(without);
            expect(s.start()).toEqual([]);
            expect(s.daemon.updates.view()).toMatchObject({ updater: false });
        },
    );

    it("LINUXINSTALL-74: nor in a build that is no release's", () => {
        const s = setup();
        expect(s.start('dev')).toEqual([]);
        expect(s.daemon.updates.view()).toMatchObject({ updater: false });
    });
});
