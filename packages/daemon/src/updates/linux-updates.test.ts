import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UpdatesResponseSchema, type LinuxOutcome, type LinuxRequest } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packReproducibleTarGz } from '../../../../tools/reproducible-tar.mjs';
import { linuxRelease, nodePin, publishLinuxRelease } from '../testing/linux-release.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { newKey, testerRelease } from '../testing/tester-release.js';
import { KeptNotes } from './kept-notes.js';
import { savedSwitchIsOn } from './linux-looks.js';
import { LinuxUpdater } from './linux-updater.js';
import { LinuxUpdates, type LinuxUpdatesOptions } from './linux-updates.js';
import { updateStatementRecord } from './statement-record.js';

/* The boxed-in Mabel's side of updates on Linux (docs/specs/linux-install.md, LINUXINSTALL-74 and 75) over
 * temp folders, a fake GitHub and throwaway keys. linux-updater.test.ts has the updater's own side. */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const INSTALLED_NODE = Buffer.from('the Node that is installed');

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-updates-'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

/* Mabel 2.6.0 running, its switch never saved and on by default */
function setup(change: Partial<LinuxUpdatesOptions> = {}) {
    const dataDir = path.join(dir, 'mabel');
    const updateDir = path.join(dataDir, 'update');
    const requestDir = path.join(dir, 'run');
    const configDir = path.join(dir, 'config');
    const notesDir = path.join(dataDir, 'installed');
    for (const folder of [updateDir, requestDir]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(dataDir, '.mabel-version'), '2.6.0\n');
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const keys = { root: newKey(), release: newKey() };
    /* real time, since a request's own time is the file's */
    const pc = { now: Date.now(), monotonicNow: 0, isGameRead: false };
    const make = (more: Partial<LinuxUpdatesOptions> = {}) =>
        new LinuxUpdates({
            configDir,
            updateDir,
            requestDir,
            installed: '2.6.0',
            startsOn: () => true,
            rootKey: keys.root.publicKey,
            floor: null,
            record: updateStatementRecord(notesDir),
            notes: new KeptNotes(notesDir),
            fetch: net.fetch,
            now: () => pc.now,
            monotonicNow: () => pc.monotonicNow,
            isGameRead: () => pc.isGameRead,
            ...change,
            ...more,
        });
    const publish = (version: string, windows: string | null = version) => {
        const release = linuxRelease({ dir, pack: packReproducibleTarGz }, version, {
            'install-release.sh': '#!/bin/sh\n',
            'node-pin': nodePin(INSTALLED_NODE),
        });
        const windowsManifest = windows === null ? undefined : testerRelease(windows).manifest;
        publishLinuxRelease(routes, release, { ...keys, windowsManifest });
    };
    /* the updater's last word */
    const say = (outcome: LinuxOutcome) =>
        fs.writeFileSync(
            path.join(updateDir, 'result.json'),
            JSON.stringify({ format: 1, at: pc.now, asked: 'idle', installed: '2.6.0', outcome }),
        );
    const requests = () => fs.readdirSync(requestDir).sort();
    const takeRequests = () => {
        for (const name of requests()) fs.rmSync(path.join(requestDir, name));
    };
    const tickAfter = async (updates: LinuxUpdates, waitMs: number) => {
        pc.now += waitMs;
        pc.monotonicNow += waitMs;
        await updates.tick();
    };
    return {
        ...{ dataDir, updateDir, requestDir, configDir, notesDir, net, routes, keys, pc },
        ...{ make, publish, say, requests, takeRequests, tickAfter },
    };
}
const requestOf = (updates: LinuxUpdates): LinuxRequest | undefined =>
    updates.view().linux?.request;

describe('when Mabel looks for a newer release, and what it asks for', () => {
    it('LINUXINSTALL-74: a minute after the start it looks, and asks for the newer release; no release is downloaded', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE - 1);
        expect(s.net.requests).toEqual([]);
        await s.tickAfter(updates, 1);
        expect(s.requests()).toEqual(['update-when-idle']);
        expect(updates.view()).toMatchObject({
            on: true,
            status: { kind: 'available', version: '2.7.0', notes: 'What changed in 2.7.0.' },
            linux: { result: null },
        });
        expect(s.net.requests.filter(url => url.includes('.tar.gz'))).toEqual([]);
    });

    it('LINUXINSTALL-74: an answer in words of a later updater is no answer, and the rest of the page’s answer stands', async () => {
        const s = setup();
        s.publish('2.7.0');
        s.say({ kind: 'put-back', version: '2.7.0', why: 'crashed' });
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        expect(updates.view().linux?.result?.outcome).toMatchObject({ why: 'crashed' });
        const file = path.join(s.updateDir, 'result.json');
        const known = fs.readFileSync(file, 'utf8');
        for (const later of [
            known.replace('"crashed"', '"too-slow"'),
            known.replace('"put-back"', '"set-aside"'),
            known.replace('"format":1', '"format":2'),
        ]) {
            expect(later).not.toBe(known);
            fs.writeFileSync(file, later);
            const answer = UpdatesResponseSchema.parse({
                ...updates.view(),
                plugins: { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null },
            });
            expect(answer).toMatchObject({
                installed: '2.6.0',
                status: { kind: 'available', version: '2.7.0' },
                linux: { result: null },
            });
        }
    });

    it('LINUXINSTALL-74: then once a day, and an hour after a look that failed', async () => {
        const s = setup();
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        expect(updates.view().status).toEqual({ kind: 'failed', reason: 'unreachable' });
        s.publish('2.6.0');
        const failedWith = s.net.requests.length;
        await s.tickAfter(updates, HOUR - 1);
        expect(s.net.requests.length).toBe(failedWith);
        await s.tickAfter(updates, 1);
        expect(updates.view().status).toEqual({ kind: 'up-to-date' });
        const lookedWith = s.net.requests.length;
        await s.tickAfter(updates, DAY - 1);
        expect(s.net.requests.length).toBe(lookedWith);
        await s.tickAfter(updates, 1);
        expect(s.net.requests.length).toBeGreaterThan(lookedWith);
        expect(s.requests()).toEqual([]);
    });

    it('LINUXINSTALL-74: while a game is read it waits, says since when, and asks once the game ends', async () => {
        const s = setup();
        s.publish('2.7.0');
        s.pc.isGameRead = true;
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        const since = s.pc.now;
        await s.tickAfter(updates, HOUR);
        expect(s.requests()).toEqual([]);
        expect(requestOf(updates)).toEqual({ kind: 'after-game', version: '2.7.0', since });
        s.pc.isGameRead = false;
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: a game started while the updater fetched it is waited for too', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        s.takeRequests();
        s.pc.isGameRead = true;
        s.say({ kind: 'game-running', version: '2.7.0' });
        await s.tickAfter(updates, MINUTE);
        expect(requestOf(updates)?.kind).toBe('after-game');
        s.pc.isGameRead = false;
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: one taken is not asked for again the same day, and after a failure in an hour', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        s.takeRequests();
        s.say({ kind: 'working', step: 'downloading', version: '2.7.0' });
        await s.tickAfter(updates, 2 * HOUR);
        expect(s.requests()).toEqual([]);
        s.say({ kind: 'failed', reason: 'unreachable' });
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
        s.takeRequests();
        await s.tickAfter(updates, HOUR - 1);
        expect(s.requests()).toEqual([]);
        await s.tickAfter(updates, DAY);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it.each<LinuxOutcome>([
        { kind: 'held', version: '2.7.0' },
        { kind: 'put-back', version: '2.7.0', why: 'failed' },
        { kind: 'put-back', version: '2.7.0', why: 'crashed' },
        { kind: 'put-back', version: '2.7.0', why: 'no-answer' },
        { kind: 'half-installed', version: '2.7.0' },
    ])(
        'LINUXINSTALL-74: one the updater leaves ($kind) waits for a tap, and a newer one does not',
        async outcome => {
            const s = setup();
            s.publish('2.7.0');
            s.say(outcome);
            const updates = s.make();
            await s.tickAfter(updates, MINUTE);
            await updates.checkNow();
            expect(updates.view().status.kind).toBe('available');
            expect(s.requests()).toEqual([]);
            expect(requestOf(updates)).toEqual({ kind: 'none' });
            s.publish('2.8.0');
            await updates.checkNow();
            expect(s.requests()).toEqual(['update-when-idle']);
        },
    );

    it('LINUXINSTALL-74: a version the updater put back silently waits for a tap with a game running, and a newer one does not', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        s.takeRequests();
        s.say({ kind: 'failed', reason: 'silent' });
        s.pc.isGameRead = true;
        await s.tickAfter(updates, DAY);
        expect(requestOf(updates)).toEqual({ kind: 'none' });
        s.publish('2.8.0');
        await s.tickAfter(updates, DAY);
        expect(requestOf(updates)).toMatchObject({ kind: 'after-game', version: '2.8.0' });
    });

    it('LINUXINSTALL-74: one the PC stopped half-way is asked for again', async () => {
        const s = setup();
        s.publish('2.7.0');
        s.say({ kind: 'put-back', version: '2.7.0', why: 'interrupted' });
        await s.tickAfter(s.make(), MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });
});

describe('a clock that is set', () => {
    it('LINUXINSTALL-74: back, just after the start: the first look is still a minute on', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        s.pc.now -= 2 * DAY;
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: back, after a look: the next tick looks, not the day it said', async () => {
        const s = setup();
        s.publish('2.6.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        s.publish('2.7.0');
        s.pc.now -= 400 * DAY;
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: back, after a request was taken: asked again a day on, as ever', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        s.takeRequests();
        s.pc.now -= 400 * DAY;
        await s.tickAfter(updates, DAY - 1);
        expect(s.requests()).toEqual([]);
        await s.tickAfter(updates, 1);
        expect(s.requests()).toEqual(['update-when-idle']);
    });
});

describe('the switch, and the buttons', () => {
    it('LINUXINSTALL-74: off and on again after a request nobody took asks again, once it has looked', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
        updates.setOn(false);
        expect(s.requests()).toEqual([]);
        updates.setOn(true);
        expect(s.requests()).toEqual([]);
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: off looks at nothing and asks for nothing; Check now says what is available', async () => {
        const s = setup({ startsOn: () => false });
        s.publish('2.7.0');
        const updates = s.make();
        await s.tickAfter(updates, DAY);
        expect(s.net.requests).toEqual([]);
        await updates.checkNow();
        expect(updates.view()).toMatchObject({
            on: false,
            status: { kind: 'available', version: '2.7.0', notes: 'What changed in 2.7.0.' },
            linux: { request: { kind: 'none' } },
        });
        expect(s.requests()).toEqual([]);
        await updates.installNow();
        expect(s.requests()).toEqual(['update-now']);
    });

    it('LINUXINSTALL-74: Check now with the switch on asks at once', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        await updates.checkNow();
        expect(s.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: turned off while it looks, nothing is asked for; a request not taken yet goes', async () => {
        const s = setup();
        s.publish('2.7.0');
        const updates = s.make();
        const looking = updates.checkNow();
        updates.setOn(false);
        await looking;
        expect(s.requests()).toEqual([]);
        expect(updates.view().on).toBe(false);

        updates.setOn(true);
        await s.tickAfter(updates, MINUTE);
        expect(s.requests()).toEqual(['update-when-idle']);
        await updates.installNow();
        updates.setOn(false);
        expect(s.requests()).toEqual(['update-now']);
    });

    it('LINUXINSTALL-73, 74: a switch nobody saved is what the install said, looks or not; a saved one wins', async () => {
        const s = setup();
        s.publish('2.6.0');
        await s.make().checkNow();
        expect(s.make({ startsOn: () => false }).view().on).toBe(false);
        s.make({ startsOn: () => false }).setOn(true);
        expect(s.make({ startsOn: () => false }).view().on).toBe(true);
    });

    it('LINUXINSTALL-74: a request nobody took is "not picked up" after 30 s, and a new tap starts again', async () => {
        const s = setup();
        const updates = s.make();
        await updates.installNow();
        const file = path.join(s.requestDir, 'update-now');
        const made = Math.floor(fs.lstatSync(file).mtimeMs);
        s.pc.now = made + 29_999;
        expect(requestOf(updates)).toEqual({ kind: 'waiting', since: made });
        s.pc.now = made + 30_000;
        expect(requestOf(updates)).toEqual({ kind: 'not-picked-up', since: made });
        fs.utimesSync(file, new Date(0), new Date(0));
        await updates.installNow();
        expect(fs.lstatSync(file).mtimeMs).toBeGreaterThanOrEqual(made);
    });
});

describe('a request made during a run of the updater', () => {
    it('LINUXINSTALL-74: waits while the updater is at work, and is late 30 s after that run ended', async () => {
        const s = setup();
        const updates = s.make();
        await updates.installNow();
        const made = Math.floor(fs.lstatSync(path.join(s.requestDir, 'update-now')).mtimeMs);
        s.pc.now = made - MINUTE;
        s.say({ kind: 'working', step: 'downloading', version: '2.7.0' });
        s.pc.now = made + 40 * MINUTE;
        expect(requestOf(updates)).toEqual({ kind: 'waiting', since: made });
        s.say({ kind: 'failed', reason: 'unreachable' });
        s.pc.now += 29_999;
        expect(requestOf(updates)).toEqual({ kind: 'waiting', since: made });
        s.pc.now += 1;
        expect(requestOf(updates)).toEqual({ kind: 'not-picked-up', since: made });
    });

    it('LINUXINSTALL-74: a run that was cut off, or one a clock put ahead, doesn’t hide that nothing takes it', async () => {
        const s = setup();
        const updates = s.make();
        await updates.installNow();
        const made = Math.floor(fs.lstatSync(path.join(s.requestDir, 'update-now')).mtimeMs);
        s.pc.now = made;
        s.say({ kind: 'working', step: 'downloading', version: '2.7.0' });
        s.pc.now = made + 70 * MINUTE - 1;
        expect(requestOf(updates)?.kind).toBe('waiting');
        s.pc.now += 1;
        expect(requestOf(updates)?.kind).toBe('not-picked-up');
        s.pc.now = made + DAY;
        s.say({ kind: 'up-to-date' });
        s.pc.now = made + MINUTE;
        expect(requestOf(updates)?.kind).toBe('not-picked-up');
    });
});

describe('a result left at working', () => {
    it('LINUXINSTALL-74: is in the answer for 70 minutes, and after that the updater cut it off and it is not', () => {
        const s = setup();
        const updates = s.make();
        s.pc.now = 1_000_000;
        s.say({ kind: 'working', step: 'installing', version: '2.7.0' });
        const at = s.pc.now;
        s.pc.now = at + 70 * MINUTE - 1;
        expect(updates.view().linux?.result?.outcome.kind).toBe('working');
        s.pc.now = at + 70 * MINUTE;
        expect(updates.view().linux?.result).toBeNull();
        /* a word that is not at work stays as long as it is there */
        s.say({ kind: 'failed', reason: 'unreachable' });
        s.pc.now += DAY;
        expect(updates.view().linux?.result?.outcome.kind).toBe('failed');
    });

    it('LINUXINSTALL-74: one dated in the future, the clock having been set back, is cut off too', () => {
        const s = setup();
        const updates = s.make();
        s.pc.now = 1_000_000;
        s.say({ kind: 'working', step: 'installing', version: '2.7.0' });
        s.pc.now -= 2 * DAY;
        expect(updates.view().linux?.result).toBeNull();
    });
});

describe('the switch as the updater reads it from the disk', () => {
    const switchOf = (s: ReturnType<typeof setup>) => ({
        configDir: s.configDir,
        updatesStartOffFile: path.join(s.dataDir, 'updates-start-off'),
    });

    it('LINUXINSTALL-64: is what Settings last saved, or what Mabel takes an unsaved one to be', () => {
        const s = setup();
        const from = switchOf(s);
        expect(savedSwitchIsOn(from)).toBe(true);
        s.make().setOn(false);
        expect(savedSwitchIsOn(from)).toBe(false);
        s.make().setOn(true);
        expect(savedSwitchIsOn(from)).toBe(true);
        /* the install line has just been run with --no-updates, and Mabel hasn't obeyed it yet */
        fs.writeFileSync(from.updatesStartOffFile, '');
        expect(savedSwitchIsOn(from)).toBe(false);
        fs.rmSync(from.updatesStartOffFile);
        fs.rmSync(path.join(s.configDir, 'updates.json'));
        fs.writeFileSync(path.join(s.configDir, 'config.json'), '{"checkForPluginUpdates":false}');
        expect(savedSwitchIsOn(from)).toBe(false);
    });

    it.each(['updates.json', 'config.json'])(
        'LINUXINSTALL-64: %s that is no file is never waited on',
        name => {
            const s = setup();
            fs.mkdirSync(path.join(s.configDir, name), { recursive: true });
            expect(() => savedSwitchIsOn(switchOf(s))).toThrow(`${name} is no file`);
        },
    );
});

describe('what it reads', () => {
    it('LINUXINSTALL-74: a key statement that can’t be written down is the disk’s fault', async () => {
        const s = setup();
        s.publish('2.7.0');
        /* a folder in the way of the file it is written to first */
        fs.mkdirSync(path.join(s.notesDir, 'statement.json.new'), { recursive: true });
        const updates = s.make();
        await updates.checkNow();
        expect(updates.view().status).toEqual({ kind: 'failed', reason: 'disk' });
    });

    it.each(['{"format":1', '{"format":1,"outcome":{"kind":"exploded"}}', ''])(
        'LINUXINSTALL-74: a result it can’t read (%j) is no answer',
        text => {
            const s = setup();
            fs.writeFileSync(path.join(s.updateDir, 'result.json'), text);
            expect(s.make().view().linux?.result).toBeNull();
        },
    );

    it('LINUXINSTALL-74: its own record unreadable: it says so, and looks and asks for nothing', async () => {
        const s = setup();
        s.publish('2.7.0');
        fs.mkdirSync(s.configDir);
        fs.writeFileSync(path.join(s.configDir, 'updates.json'), '{"format":1,');
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        expect(updates.view()).toMatchObject({ on: false, status: { kind: 'state-unreadable' } });
        expect(() => updates.setOn(true)).toThrow(/off: the update record can't be read/);
        await expect(updates.checkNow()).rejects.toThrow(/off: the update record can't be read/);
        /* nor does an install's --no-updates write over a record nobody could read */
        const turnPluginsOff = vi.fn();
        updates.obeyStartOff({ kind: 'there', mark: 1 }, turnPluginsOff);
        expect(turnPluginsOff).not.toHaveBeenCalled();
        expect(fs.readFileSync(path.join(s.configDir, 'updates.json'), 'utf8')).toBe(
            '{"format":1,',
        );
        expect(s.net.requests).toEqual([]);
        expect(s.requests()).toEqual([]);
    });

    it('LINUXINSTALL-74: a build with no update key says so and asks nothing', async () => {
        const s = setup({ rootKey: null });
        const updates = s.make();
        await s.tickAfter(updates, MINUTE);
        expect(updates.view().status).toEqual({ kind: 'no-key' });
        expect(() => updates.setOn(true)).toThrow(/off: this build has no update key/);
        await expect(updates.checkNow()).rejects.toThrow(/off: this build has no update key/);
        expect(s.net.requests).toEqual([]);
    });

    it('LINUXINSTALL-74: an older release than the one that runs is refused, and one not signed by our key', async () => {
        const s = setup();
        s.publish('2.5.0');
        const updates = s.make();
        await updates.checkNow();
        expect(updates.view().status).toEqual({ kind: 'refused', reason: 'older-version' });
        s.keys.release = newKey();
        s.publish('2.7.0');
        const stranger = s.make({ rootKey: newKey().publicKey });
        await stranger.checkNow();
        expect(stranger.view().status.kind).toBe('refused');
        expect(s.requests()).toEqual([]);
    });

    it.each([
        ['there are none', null],
        ["they are another version's", '2.6.9'],
    ])(
        'LINUXINSTALL-74: with no notes (%s) the update goes on without them',
        async (_why, windows) => {
            const s = setup();
            s.publish('2.7.0', windows);
            const updates = s.make();
            await updates.checkNow();
            expect(updates.view().status).toEqual({
                kind: 'available',
                version: '2.7.0',
                notes: '',
            });
            expect(s.requests()).toEqual(['update-when-idle']);
        },
    );
});

describe('the whole way, with the real updater', () => {
    it('LINUXINSTALL-74, 75: it takes what Mabel asked for, and the new Mabel says what is new in it', async () => {
        const s = setup();
        s.publish('2.7.0');
        fs.mkdirSync(path.join(s.dataDir, 'node'));
        const before = s.make();
        await before.checkNow();
        /* the Node it pins isn't served: this release has the one installed */
        const pin = nodePin(INSTALLED_NODE).trim().split(' ')[2] ?? '';
        fs.writeFileSync(path.join(s.dataDir, 'node/.mabel-node-sha256'), `${pin}\n`);
        await new LinuxUpdater({
            dataDir: s.dataDir,
            requestDir: s.requestDir,
            ownVersion: '2.6.0',
            rootKey: s.keys.root.publicKey,
            floor: null,
            now: () => s.pc.now,
            fetch: s.net.fetch,
            fetchLarge: s.net.fetch,
            askGame: () => Promise.resolve({ reading: false }),
            isSwitchOn: () => true,
            run: () => {
                fs.writeFileSync(path.join(s.dataDir, '.mabel-version'), '2.7.0\n');
                return Promise.resolve(0);
            },
        }).run();
        const after = s.make({ installed: '2.7.0' });
        expect(after.view()).toMatchObject({
            installed: '2.7.0',
            status: { kind: 'up-to-date' },
            installedNotes: 'What changed in 2.7.0.',
            linux: {
                result: { outcome: { kind: 'installed', version: '2.7.0', from: '2.6.0' } },
                request: { kind: 'none' },
            },
        });
    });

    it('LINUXINSTALL-75: an install by the line has its notes after the first look; before it, none', async () => {
        const s = setup();
        s.publish('2.6.0');
        const updates = s.make();
        expect(updates.view()).not.toHaveProperty('installedNotes');
        await updates.checkNow();
        expect(updates.view().installedNotes).toBe('What changed in 2.6.0.');
        fs.writeFileSync(path.join(s.notesDir, 'release-notes.json'), '{');
        expect(s.make().view()).not.toHaveProperty('installedNotes');
    });
});

describe('what an earlier run left', () => {
    it('LINUXINSTALL-74: a version it found stays said, and is asked for once this run has looked itself', async () => {
        const world = setup();
        world.publish('2.7.0');
        await world.tickAfter(world.make(), MINUTE);
        world.takeRequests();
        const again = world.make();
        expect(again.view().status).toMatchObject({ kind: 'available', version: '2.7.0' });
        await world.tickAfter(again, MINUTE - 1);
        expect(world.requests()).toEqual([]);
        await world.tickAfter(again, 1);
        expect(world.requests()).toEqual(['update-when-idle']);
        /* and once it is the one that runs, it is no longer offered */
        const installed = world.make({ installed: '2.7.0' });
        expect(installed.view().status).toEqual({ kind: 'up-to-date' });
    });

    it('LINUXINSTALL-74: the minute is counted from Mabel’s start, not the PC’s', async () => {
        const world = setup();
        world.pc.monotonicNow = 5 * DAY;
        const updates = world.make();
        await world.tickAfter(updates, MINUTE - 1);
        expect(world.net.requests).toEqual([]);
    });

    it('LINUXINSTALL-74: an answer from before this run’s request is no answer to it', async () => {
        const world = setup();
        world.publish('2.7.0');
        /* an earlier run's: a silent failure names no version, so it holds none back */
        world.say({ kind: 'failed', reason: 'silent' });
        const updates = world.make();
        await world.tickAfter(updates, MINUTE);
        expect(world.requests()).toEqual(['update-when-idle']);
        world.takeRequests();
        await world.tickAfter(updates, DAY);
        expect(world.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: a game that stood in the way of an earlier request has this one asked for once', async () => {
        const world = setup();
        world.publish('2.7.0');
        world.say({ kind: 'game-running', version: '2.7.0' });
        const updates = world.make();
        await world.tickAfter(updates, MINUTE);
        world.takeRequests();
        await world.tickAfter(updates, MINUTE);
        expect(world.requests()).toEqual([]);
    });
});

describe('a look, and what it leaves alone', () => {
    it('LINUXINSTALL-74: one under way is said', async () => {
        const world = setup();
        world.publish('2.7.0');
        const updates = world.make();
        const looking = updates.checkNow();
        expect(updates.view().status).toEqual({ kind: 'checking' });
        await looking;
        expect(updates.view().status.kind).toBe('available');
    });

    it('LINUXINSTALL-74: a request nobody took keeps its time through the next day’s look', async () => {
        const world = setup();
        world.publish('2.7.0');
        const updates = world.make();
        await world.tickAfter(updates, MINUTE);
        const file = path.join(world.requestDir, 'update-when-idle');
        fs.utimesSync(file, new Date(5000), new Date(5000));
        await world.tickAfter(updates, DAY);
        expect(requestOf(updates)).toEqual({ kind: 'not-picked-up', since: 5000 });
        /* saving "on" again takes back none that waits */
        updates.setOn(true);
        expect(world.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: a version that waits for a game has waited since it was found, not since the last look', async () => {
        const world = setup();
        world.publish('2.7.0');
        world.pc.isGameRead = true;
        const updates = world.make();
        await world.tickAfter(updates, MINUTE);
        const since = world.pc.now;
        const before = world.net.requests.length;
        await world.tickAfter(updates, DAY);
        expect(world.net.requests.length).toBeGreaterThan(before);
        expect(requestOf(updates)).toEqual({ kind: 'after-game', version: '2.7.0', since });
        /* its notes are kept from the first look */
        expect(world.net.requests.slice(before).filter(url => /update-manifest/.test(url))).toEqual(
            [],
        );
    });

    it('LINUXINSTALL-74: turned off and on again it looks at the next tick, not a day on', async () => {
        const world = setup();
        world.publish('2.6.0');
        const updates = world.make();
        await world.tickAfter(updates, MINUTE);
        updates.setOn(false);
        updates.setOn(true);
        world.publish('2.7.0');
        await world.tickAfter(updates, MINUTE);
        expect(world.requests()).toEqual(['update-when-idle']);
    });

    it('LINUXINSTALL-74: no release on Linux waits for a yes, so a yes installs nothing', async () => {
        const world = setup();
        await expect(world.make().accept()).rejects.toThrow(/waits for a yes/);
        expect(world.requests()).toEqual([]);
    });
});

describe('a look that stopped', () => {
    it('LINUXINSTALL-74: with the key statement’s record unreadable it says the record, not the network', async () => {
        const world = setup();
        world.publish('2.7.0');
        fs.mkdirSync(path.join(world.notesDir, 'statement.json'), { recursive: true });
        const updates = world.make();
        await updates.checkNow();
        expect(updates.view().status).toEqual({ kind: 'state-unreadable' });
        expect(world.requests()).toEqual([]);
    });

    it('LINUXINSTALL-74: a fault in Mabel is called that, not the disk', async () => {
        const world = setup();
        world.publish('2.7.0');
        const record = updateStatementRecord(world.notesDir);
        vi.spyOn(record, 'raise').mockImplementation(() => {
            throw new TypeError('a fault');
        });
        const updates = world.make({ record });
        await updates.checkNow();
        expect(updates.view().status).toEqual({ kind: 'failed', reason: 'internal' });
    });

    it('LINUXINSTALL-74: a look it can’t write down still counts in this run', async () => {
        const world = setup();
        world.publish('2.7.0');
        const updates = world.make();
        fs.writeFileSync(world.configDir, 'a file where the folder goes');
        await updates.checkNow();
        expect(updates.view().status.kind).toBe('available');
        expect(world.requests()).toEqual(['update-when-idle']);
    });
});
