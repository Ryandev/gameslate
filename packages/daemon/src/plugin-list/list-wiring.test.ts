import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MabelDaemon } from '../server.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { publishList } from '../testing/plugin-list-release.js';
import {
    newKey,
    publishRelease,
    signed,
    statementFile,
    testerRelease,
} from '../testing/tester-release.js';
import { BUILT_IN_STATEMENT_FLOOR } from '../updates/statement-floor.js';
import { UpdateRoutes } from '../updates/update-routes.js';
import { testerUpdater } from '../updates/tester-updater.js';
import type { InstallRoutes } from '../install/install-routes.js';
import { pluginSwitchOn } from '../install/update-switch.js';
import { pluginListWiring, wireListChecks } from './list-wiring.js';

/*
 * PLUGINS-21 and 17: the list's checker and the tester build's updater, made from the one record
 * by the real wiring (cli.ts does the same two calls), so a list check's statement is not put
 * back by the updater's next save.
 */

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-list-wiring-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('the checker and the updater share one record', () => {
    it('PLUGINS-21: a list check raises the record, the updater saves, and an older statement is still refused', async () => {
        const root = newKey();
        const release = newKey();
        const routes = new Map<string, FakeRoute>();
        const net = fakeFetch(routes);
        const now = () => Date.parse('2026-12-31T12:00:00Z');
        const { checker, record } = pluginListWiring({
            dir,
            updateDir: path.join(dir, 'update'),
            fetch: net.fetch,
            rootKey: root.publicKey,
            installer: { indexInstalled: () => true, wanted: () => ({}) },
            switchOn: () => true,
            testerBuild: true,
            now,
        });
        fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'app', 'mabel.mjs'), '/* 2.3.0 */\n');
        /* a test double: the updater reads only these members of the daemon */
        const daemon = {
            updates: new UpdateRoutes(null),
            activeGame: () => null,
            port: 0,
        } as unknown as MabelDaemon;
        /* serials start above the built-in floor (UPDATES-35); open before the list is read: its memory holds no statement */
        const { updater, timer } = testerUpdater({
            appDir: dir,
            installed: '2.3.0',
            daemon,
            fetch: () => net.fetch,
            restart: () => {},
            rootKey: root.publicKey,
            floor: BUILT_IN_STATEMENT_FLOOR,
            record,
        });
        clearInterval(timer);

        publishList(routes, { statementKey: root, named: release, statementSerial: 3 });
        expect(await checker.check('start')).toMatchObject({
            asked: true,
            outcome: { kind: 'current' },
        });
        expect(record.seen()?.serial).toBe(3);

        updater.setOn(true); /* a save: the whole memory goes back to state.json */
        expect(record.seen()?.serial).toBe(3);

        /* the updater's own road, opened before the list raised the record: an older statement is
         * refused there too, which only the shared record can tell it */
        const older = statementFile(2, release.publicKey);
        const build = testerRelease('2.4.0');
        publishRelease(routes, build, {
            statement: older,
            statementSig: signed('statement', older, root),
            manifestSig: signed('manifest', build.manifest, release),
        });
        await updater.checkNow();
        expect(updater.view().status).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(record.seen()?.serial).toBe(3);

        publishList(routes, { statementKey: root, named: release, statementSerial: 2 });
        expect(await checker.check('check-now')).toEqual({
            asked: true,
            outcome: { kind: 'refused', reason: 'statement-older' },
        });
        expect(record.seen()?.serial).toBe(3);
    });

    it('PLUGINS-21: the daemon’s wiring gives the routes their checker, and the switch is read from config.json at each ask', async () => {
        const net = fakeFetch(new Map());
        const routes: Pick<InstallRoutes, 'listChecker'> = { listChecker: null };
        const configDir = path.join(dir, 'config');
        fs.mkdirSync(configDir);
        const record = wireListChecks({
            installer: { indexInstalled: () => true, wanted: () => ({}) },
            routes,
            paths: {
                installedRoot: dir,
                configDir,
                updatesStartOffFile: path.join(configDir, 'start-off'),
            },
            tester: { appDir: undefined },
            fetch: () => net.fetch,
            switchOn: pluginSwitchOn(
                { configDir, updatesStartOffFile: path.join(configDir, 'start-off') },
                () => null,
            ),
        });
        expect(record.current()).toBeNull();
        const checker = routes.listChecker;
        expect(checker).not.toBeNull();
        fs.writeFileSync(
            path.join(configDir, 'config.json'),
            JSON.stringify({ checkForPluginUpdates: false }),
        );
        expect(await checker?.check('start')).toEqual({ asked: false, why: 'switch-off' });
        expect(net.requests).toEqual([]);
        fs.rmSync(path.join(configDir, 'config.json'));
        /* an unbundled run holds no root key (UPDATES-13): asked, and refused before any request */
        expect(await checker?.check('start')).toEqual({
            asked: true,
            outcome: { kind: 'refused', reason: 'no-root-key' },
        });
    });

    it('PLUGINS-21: a PC with no updater (not the tester build) reads and writes the same record in its install folder', async () => {
        const root = newKey();
        const release = newKey();
        const routes = new Map<string, FakeRoute>();
        const net = fakeFetch(routes);
        publishList(routes, { statementKey: root, named: release, statementSerial: 3 });
        const { checker, record } = pluginListWiring({
            dir,
            updateDir: null,
            fetch: net.fetch,
            rootKey: root.publicKey,
            installer: { indexInstalled: () => true, wanted: () => ({}) },
            switchOn: () => true,
            testerBuild: false,
            now: () => Date.parse('2026-12-31T12:00:00Z'),
        });
        expect((await checker.check('start')).asked).toBe(true);
        expect(record.current()?.serial).toBe(3);
        expect(fs.existsSync(path.join(dir, 'statement.json'))).toBe(true);
        expect(fs.existsSync(path.join(dir, 'update'))).toBe(false);
    });

    it('UPDATES-35: the real wiring gives the list the built-in floor: a fresh install offered an older statement records nothing', async () => {
        const root = newKey();
        const release = newKey();
        const routes = new Map<string, FakeRoute>();
        const net = fakeFetch(routes);
        publishList(routes, {
            statementKey: root,
            named: release,
            statementSerial: BUILT_IN_STATEMENT_FLOOR.serial - 1,
        });
        const { checker, record } = pluginListWiring({
            dir,
            updateDir: null,
            fetch: net.fetch,
            rootKey: root.publicKey,
            installer: { indexInstalled: () => true, wanted: () => ({}) },
            switchOn: () => true,
            testerBuild: false,
            now: () => Date.parse('2026-12-31T12:00:00Z'),
        });
        await checker.check('start');
        expect(record.current()).toBeNull();
    });
});
