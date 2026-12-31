import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { publishList } from '../testing/plugin-list-release.js';
import { newKey } from '../testing/tester-release.js';
import { LIST_CHECK_EVERY_MS } from './check-due.js';
import { readLastCheck } from './last-check.js';
import { pluginListWiring } from './list-wiring.js';

/*
 * PLUGINS-21 through the real wiring (list-wiring.ts): a fake GitHub, throwaway keys, a clock
 * the test moves. What is counted is the requests that reach the fake network.
 */

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-list-checker-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const START = Date.parse('2026-12-31T12:00:00Z');
const WANTED: Record<
    string,
    {
        permissions: { key: string; label: string }[];
        failedSha256: string | null;
        reason: string | null;
    }
> = { demo: { permissions: [], failedSha256: null, reason: null } };

function rig(
    over: {
        index?: boolean;
        wanted?: boolean;
        on?: boolean;
        published?: boolean;
        testerBuild?: boolean;
    } = {},
) {
    const root = newKey();
    const release = newKey();
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const clock = { now: START };
    const state = { index: over.index ?? true, wanted: over.wanted ?? false, on: over.on ?? true };
    if (over.published !== false)
        publishList(routes, { statementKey: root, named: release, statementSerial: 3 });
    const { checker, record } = pluginListWiring({
        dir,
        updateDir: path.join(dir, 'update'),
        fetch: net.fetch,
        rootKey: root.publicKey,
        installer: {
            indexInstalled: () => state.index,
            /* the installer's wanted table, as far as the checker reads it: its ids */
            wanted: () => (state.wanted ? WANTED : {}),
        },
        switchOn: () => state.on,
        testerBuild: over.testerBuild ?? false,
        now: () => clock.now,
    });
    return { checker, record, net, clock, state, root, release, routes };
}

describe('the checker asks for the list as PLUGINS-21 says', () => {
    it('PLUGINS-21: at the start and when Settings opens, once a day, and the outcome and time are kept', async () => {
        const t = rig();
        const first = await t.checker.check('start');
        expect(first).toMatchObject({ asked: true, outcome: { kind: 'current' } });
        const requests = t.net.requests.length;
        expect(requests).toBeGreaterThan(0);
        expect(readLastCheck(dir)).toEqual({
            kind: 'read',
            check: { at: START, outcome: 'current', reason: null },
        });
        t.clock.now += LIST_CHECK_EVERY_MS - 1;
        expect(await t.checker.check('settings-opened')).toEqual({ asked: false, why: 'not-due' });
        expect(await t.checker.check('start')).toEqual({ asked: false, why: 'not-due' });
        expect(t.net.requests).toHaveLength(requests);
        t.clock.now += 1;
        expect((await t.checker.check('settings-opened')).asked).toBe(true);
    });

    it('PLUGINS-21: a check that failed is not asked again until a day has passed', async () => {
        const t = rig({ published: false });
        expect(await t.checker.check('start')).toMatchObject({
            asked: true,
            outcome: { kind: 'unreachable' },
        });
        expect(readLastCheck(dir)).toMatchObject({
            kind: 'read',
            check: { outcome: 'unreachable' },
        });
        const requests = t.net.requests.length;
        expect(await t.checker.check('start')).toEqual({ asked: false, why: 'not-due' });
        expect(t.net.requests).toHaveLength(requests);
    });

    it('PLUGINS-21: a barebones install makes no request, but the first start of a wanted install does, once', async () => {
        const t = rig({ index: false });
        expect(await t.checker.check('start')).toEqual({ asked: false, why: 'no-index-plugin' });
        expect(await t.checker.check('settings-opened')).toEqual({
            asked: false,
            why: 'no-index-plugin',
        });
        expect(t.net.requests).toEqual([]);
        t.state.wanted = true;
        expect((await t.checker.check('settings-opened')).asked).toBe(false);
        expect((await t.checker.check('start')).asked).toBe(true);
        expect((await t.checker.check('start')).asked).toBe(false);
    });

    it('PLUGINS-21: the switch off stops the automatic asks and Check now still asks', async () => {
        const t = rig({ on: false, wanted: true });
        expect(await t.checker.check('start')).toEqual({ asked: false, why: 'switch-off' });
        expect(await t.checker.check('settings-opened')).toEqual({
            asked: false,
            why: 'switch-off',
        });
        expect(t.net.requests).toEqual([]);
        expect((await t.checker.check('check-now')).asked).toBe(true);
        expect(t.net.requests.length).toBeGreaterThan(0);
        /* and again at once: Check now always asks */
        const before = t.net.requests.length;
        expect((await t.checker.check('check-now')).asked).toBe(true);
        expect(t.net.requests.length).toBeGreaterThan(before);
    });

    it('PLUGINS-21: Mabel’s own daily check asks in the tester build only', async () => {
        expect(await rig().checker.check('daily-check')).toEqual({
            asked: false,
            why: 'not-a-moment',
        });
        expect((await rig({ testerBuild: true }).checker.check('daily-check')).asked).toBe(true);
    });

    it('PLUGINS-21: a damaged last-check file is due, and the check puts a good one over it', async () => {
        const t = rig();
        fs.writeFileSync(path.join(dir, 'plugin-list-last-check.json'), 'garbage');
        expect((await t.checker.check('start')).asked).toBe(true);
        expect(readLastCheck(dir).kind).toBe('read');
    });

    it('PLUGINS-21: an unreadable list state is the check’s outcome and its time is kept', async () => {
        const t = rig();
        fs.writeFileSync(path.join(dir, 'plugin-list-state.json'), 'garbage');
        expect(await t.checker.check('start')).toEqual({
            asked: true,
            outcome: { kind: 'refused', reason: 'state-unreadable' },
        });
        expect(readLastCheck(dir)).toMatchObject({
            kind: 'read',
            check: { outcome: 'refused', reason: 'state-unreadable' },
        });
    });

    it('PLUGINS-21: a last-check file the disk refuses does not make every Settings open a request', async () => {
        const t = rig();
        /* a folder where the file should go: the write is refused, as a full or read-only disk does */
        fs.mkdirSync(path.join(dir, 'plugin-list-last-check.json'));
        expect((await t.checker.check('settings-opened')).asked).toBe(true);
        const requests = t.net.requests.length;
        expect(await t.checker.check('settings-opened')).toEqual({ asked: false, why: 'not-due' });
        expect(t.net.requests).toHaveLength(requests);
    });
});
