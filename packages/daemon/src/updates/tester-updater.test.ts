import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MabelDaemon } from '../server.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    newKey,
    publishRelease,
    signed,
    statementFile,
    testerRelease,
} from '../testing/tester-release.js';
import {
    RESTART_TO_UPDATE,
    SMALL_FETCH_TIMEOUT_MS,
    confirmFirstStart,
    startTesterUpdates,
    ZIP_FETCH_TIMEOUT_MS,
} from './tester-updater.js';
import { APP_PATH_VALUE, DISPLAY_VERSION_VALUE, type AppsListEntry } from './apps-list.js';
import { BUILT_IN_STATEMENT_FLOOR } from './statement-floor.js';
import { updateStatementRecord } from './statement-record.js';
import { UpdateRoutes } from './update-routes.js';
import { FIRST_STATE, writeUpdateState } from './update-state.js';
import { FIRST_CHECK_AFTER_MS } from './updater.js';

let tmp = '';
/* the record the list and the updater share, in the install folder beside update/ */
const recordOf = () => updateStatementRecord(tmp, path.join(tmp, 'update'));
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-tester-updater-'));
    fs.mkdirSync(path.join(tmp, 'app'), { recursive: true });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* the parts of the daemon the updater touches; `game` is what activeGame() answers */
function fakeDaemon(game: { id: string | null } = { id: null }, port = 0) {
    const daemon = { updates: new UpdateRoutes(null), activeGame: () => game.id, port };
    /* a test double: only these members are read */
    return daemon as unknown as MabelDaemon;
}

describe('startTesterUpdates', () => {
    const timeouts: number[] = [];
    const fetchFor = (ms: number) => {
        timeouts.push(ms);
        return fakeFetch(new Map()).fetch;
    };
    const shutdown = () => Promise.resolve();

    it('UPDATES-08: no updater unless Mabel.cmd named the folder', () => {
        const daemon = fakeDaemon();
        expect(
            startTesterUpdates(
                { appDir: undefined, installed: '2.3.0', record: recordOf() },
                daemon,
                fetchFor,
                shutdown,
            ),
        ).toEqual([]);
        expect(daemon.updates.view()).toEqual({ updater: false });
        expect(timeouts).toEqual([]);
    });

    it('UPDATES-08: the tester build’s updater gets the routes, a short timeout for the signed files and a long one for the zip', () => {
        const daemon = fakeDaemon();
        const timers = startTesterUpdates(
            { appDir: tmp, installed: '2.3.0', record: recordOf() },
            daemon,
            fetchFor,
            shutdown,
        );
        expect(timers).toHaveLength(1);
        for (const t of timers) clearInterval(t);
        expect(timeouts).toEqual([SMALL_FETCH_TIMEOUT_MS, ZIP_FETCH_TIMEOUT_MS]);
        expect(ZIP_FETCH_TIMEOUT_MS).toBeGreaterThanOrEqual(10 * 60 * 1000);
        expect(fs.existsSync(path.join(tmp, 'update', 'state.json'))).toBe(true);
    });

    it('UPDATES-08: a folder that isn’t absolute, or a build with no release version, fails loud', () => {
        expect(() =>
            startTesterUpdates(
                { appDir: '', installed: '2.3.0', record: recordOf() },
                fakeDaemon(),
                fetchFor,
                shutdown,
            ),
        ).toThrow(/MABEL_APP_DIR must be/);
        expect(() =>
            startTesterUpdates(
                { appDir: tmp, installed: 'dev', record: recordOf() },
                fakeDaemon(),
                fetchFor,
                shutdown,
            ),
        ).toThrow(/needs a release version, not "dev"/);
    });
});

describe('startTesterUpdates, wired to the daemon and the launcher', () => {
    afterEach(() => vi.useRealTimers());

    it('UPDATES-15, UPDATES-16: the routes are the updater’s, it waits while the daemon reads a game, then exits with the launcher’s code', async () => {
        vi.useFakeTimers({ now: Date.parse('2026-12-17T12:00:00Z') });
        writeUpdateState(path.join(tmp, 'update'), { ...FIRST_STATE, on: true });
        const root = newKey();
        const key = newKey();
        const routes = new Map<string, FakeRoute>();
        const release = testerRelease('2.4.0');
        const statement = statementFile(BUILT_IN_STATEMENT_FLOOR.serial + 1, key.publicKey);
        publishRelease(routes, release, {
            statement,
            statementSig: signed('statement', statement, root),
            manifestSig: signed('manifest', release.manifest, key),
        });
        const game = { id: 'a-game' as string | null };
        const daemon = fakeDaemon(game);
        const codes: number[] = [];
        const timers = startTesterUpdates(
            { appDir: tmp, installed: '2.3.0', rootKey: root.publicKey, record: recordOf() },
            daemon,
            () => fakeFetch(routes).fetch,
            code => {
                codes.push(code);
                return Promise.resolve();
            },
        );
        try {
            expect(daemon.updates.view()).toMatchObject({
                updater: true,
                installed: '2.3.0',
            });
            await vi.advanceTimersByTimeAsync(FIRST_CHECK_AFTER_MS + 60 * 1000);
            expect(daemon.updates.view()).toMatchObject({ status: { kind: 'ready' } });
            expect(codes).toEqual([]);
            game.id = null;
            await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
            expect(codes).toEqual([RESTART_TO_UPDATE]);
        } finally {
            for (const t of timers) clearInterval(t);
        }
    });

    it('UPDATES-35: the tester build’s updater refuses a statement below the floor built into it, on an install that has seen none', async () => {
        vi.useFakeTimers({ now: Date.parse('2026-12-17T12:00:00Z') });
        writeUpdateState(path.join(tmp, 'update'), { ...FIRST_STATE, on: true });
        const root = newKey();
        const key = newKey();
        const routes = new Map<string, FakeRoute>();
        const release = testerRelease('2.4.0');
        const statement = statementFile(BUILT_IN_STATEMENT_FLOOR.serial - 1, key.publicKey);
        publishRelease(routes, release, {
            statement,
            statementSig: signed('statement', statement, root),
            manifestSig: signed('manifest', release.manifest, key),
        });
        const daemon = fakeDaemon();
        const timers = startTesterUpdates(
            { appDir: tmp, installed: '2.3.0', rootKey: root.publicKey, record: recordOf() },
            daemon,
            () => fakeFetch(routes).fetch,
            () => Promise.resolve(),
        );
        try {
            await vi.advanceTimersByTimeAsync(FIRST_CHECK_AFTER_MS + 60 * 1000);
            expect(daemon.updates.view()).toMatchObject({
                status: { kind: 'refused', reason: 'statement-older' },
            });
        } finally {
            for (const t of timers) clearInterval(t);
        }
    });

    /* not a budget: room for a loaded machine (testing.md) */
    it(
        'UPDATES-24: an update’s first start is confirmed by the daemon’s own /healthz, which removes update/trial',
        { timeout: 60_000 },
        async () => {
            const asked: string[] = [];
            const server = http.createServer((req, res) => {
                asked.push(`${req.headers.host ?? ''}${req.url ?? ''}`);
                res.writeHead(req.url === '/healthz' ? 200 : 404);
                res.end();
            });
            await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            const trial = path.join(tmp, 'update', 'trial');
            fs.mkdirSync(path.dirname(trial), { recursive: true });
            fs.writeFileSync(trial, '');
            const log = vi.spyOn(console, 'error').mockImplementation(() => {});
            const timers = startTesterUpdates(
                { appDir: tmp, installed: '2.3.0', record: recordOf() },
                fakeDaemon({ id: null }, port),
                () => fakeFetch(new Map()).fetch,
                () => Promise.resolve(),
            );
            try {
                /* room for a loaded machine: polled, not a fixed wait */
                for (let i = 0; i < 600 && fs.existsSync(trial); i++)
                    await new Promise(r => setTimeout(r, 50));
                expect(fs.existsSync(trial)).toBe(false);
                expect(asked).toEqual([`127.0.0.1:${port}/healthz`]);
            } finally {
                for (const t of timers) clearInterval(t);
                log.mockRestore();
                server.close();
            }
        },
    );
});

describe('confirmFirstStart (UPDATES-37, 38)', () => {
    const FOLDER = 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Mabel';
    /* an Apps list entry of this folder, kept in memory: the registry is never touched */
    function entryWorld(version: string) {
        const values: Record<string, string> = {
            [APP_PATH_VALUE]: FOLDER,
            [DISPLAY_VERSION_VALUE]: version,
        };
        const entry: AppsListEntry = {
            read: name => Promise.resolve(values[name] ?? null),
            write: (name, data) => {
                values[name] = data;
                return Promise.resolve();
            },
        };
        return { entry, values };
    }
    const confirm = (appsList: AppsListEntry | null, log: (line: string) => void = () => {}) =>
        confirmFirstStart({
            appsList,
            installFolder: FOLDER,
            version: '2.6.0',
            updateDir: path.join(tmp, 'update'),
            ask: () => Promise.resolve({ ok: true }),
            wait: () => Promise.resolve(),
            log,
        });
    const markTrial = () => {
        fs.mkdirSync(path.join(tmp, 'update'), { recursive: true });
        fs.writeFileSync(path.join(tmp, 'update', 'trial'), '');
    };

    it('UPDATES-37: a confirmed first start puts the running version in the Apps list', async () => {
        const world = entryWorld('2.5.0');
        markTrial();
        const lines: string[] = [];
        await confirm(world.entry, line => lines.push(line));
        expect(world.values[DISPLAY_VERSION_VALUE]).toBe('2.6.0');
        expect(lines.join('\n')).toContain('the Apps list now says Mabel 2.6.0');
    });

    it('UPDATES-38: a start with no update writes nothing', async () => {
        const world = entryWorld('2.5.0');
        await confirm(world.entry);
        expect(world.values[DISPLAY_VERSION_VALUE]).toBe('2.5.0');
    });

    it('UPDATES-37: no Apps list (not Windows) is fine, and a write that fails is logged, never thrown', async () => {
        markTrial();
        await confirm(null);
        markTrial();
        const lines: string[] = [];
        const broken: AppsListEntry = {
            read: name => Promise.resolve(name === APP_PATH_VALUE ? FOLDER : '2.5.0'),
            write: () => Promise.reject(new Error('access denied')),
        };
        await confirm(broken, line => lines.push(line));
        expect(lines.join('\n')).toContain("Apps list's version couldn't be written");
        expect(lines.join('\n')).toContain('access denied');
    });
});
