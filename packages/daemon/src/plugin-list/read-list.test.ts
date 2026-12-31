import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILT_IN_STATEMENT_FLOOR } from '../updates/statement-floor.js';
import { KNOWN_PLUGINS } from '../install/known-plugins.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    listBytes,
    listEntry,
    NEWER,
    PIN,
    publishList,
    type PublishedList,
} from '../testing/plugin-list-release.js';
import { newKey, statementFile } from '../testing/tester-release.js';
import { sha256Hex } from '../updates/signed-files.js';
import { MAX_LIST_BYTES } from './list-file.js';
import { updateStatementRecord } from './list-state.js';
import { loadKeptList, readPluginList, type ReadListOptions } from './read-list.js';

/*
 * PLUGINS-16, 17: the reading side of the signed plugin list, through `readPluginList` with a
 * fake GitHub and throwaway keys made here (never the maintainer's).
 */

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-list-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const resetDir = () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
};

const START = Date.parse('2026-12-31T12:00:00Z');
const STATE_FILE = () => path.join(dir, 'plugin-list-state.json');
const asked = (requests: string[]) => requests.map(r => r.split('/').pop());

function rig() {
    const root = newKey();
    const release = newKey();
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const clock = { now: START };
    const record = updateStatementRecord(path.join(dir, 'update'));
    const publish = (over: Partial<PublishedList> = {}) =>
        publishList(routes, { statementKey: root, named: release, ...over });
    const options = (extra: Partial<ReadListOptions> = {}): ReadListOptions => ({
        fetch: net.fetch,
        rootKey: root.publicKey,
        dir,
        record,
        floor: null,
        index: KNOWN_PLUGINS,
        now: () => clock.now,
        ...extra,
    });
    const read = (extra: Partial<ReadListOptions> = {}) => readPluginList(options(extra));
    return { root, release, routes, net, clock, record, publish, read };
}

describe('the signed plugin list is read in order (PLUGINS-16)', () => {
    it('PLUGINS-16: a list that passes every check is used, entry by entry', async () => {
        const t = rig();
        t.publish();
        const out = await t.read();
        expect(out).toMatchObject({ kind: 'current', sequence: 1, skipped: [] });
        if (out.kind !== 'current') throw new Error('expected a current list');
        expect(out.listed.map(l => [l.entry.id, l.entry.version])).toEqual([[PIN.id, NEWER]]);
        expect(asked(t.net.requests)).toEqual([
            'release-key.json',
            'release-key.json.sig',
            'plugin-list.json',
            'plugin-list.json.sig',
        ]);
    });

    it('PLUGINS-16: a statement the root key did not sign stops everything, and the list is never asked for', async () => {
        const t = rig();
        t.publish({ statementKey: newKey() });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'statement-signature' });
        expect(asked(t.net.requests)).toEqual(['release-key.json', 'release-key.json.sig']);
        expect(fs.existsSync(STATE_FILE())).toBe(false);
    });

    it('PLUGINS-16: a list signed by a key the statement does not name is refused and nothing is kept', async () => {
        const t = rig();
        t.publish({ listKey: newKey() });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-signature' });
        expect(fs.existsSync(STATE_FILE())).toBe(false);
    });

    it('PLUGINS-16: a list signature made under another kind’s label does not verify', async () => {
        for (const listLabel of ['statement', 'manifest'] as const) {
            resetDir();
            const t = rig();
            t.publish({ listLabel });
            expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-signature' });
        }
    });

    it('PLUGINS-16: a statement that names no release key refuses the list before it is fetched', async () => {
        const t = rig();
        t.publish({ named: null, listKey: t.release });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'no-release-key' });
        expect(asked(t.net.requests)).not.toContain('plugin-list.json');
    });

    it('PLUGINS-16: a build with no root key asks for nothing', async () => {
        const t = rig();
        t.publish();
        expect(await t.read({ rootKey: null })).toEqual({ kind: 'refused', reason: 'no-root-key' });
        expect(t.net.requests).toEqual([]);
    });

    it('PLUGINS-16: a signed list of another product is refused', async () => {
        const t = rig();
        t.publish({ list: listBytes({ product: 'mabel-windows-tester' }) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'wrong-product' });
        expect(fs.existsSync(STATE_FILE())).toBe(false);
    });

    it('PLUGINS-16: signed bytes that are not a list are refused as the wrong shape', async () => {
        for (const list of [
            Buffer.from('not json'),
            Buffer.from('{"product":"mabel-plugin-list"}'),
        ]) {
            resetDir();
            const t = rig();
            t.publish({ list });
            expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-invalid' });
        }
    });

    it('PLUGINS-16: a list naming one plugin twice is refused whole', async () => {
        const t = rig();
        t.publish({ list: listBytes({ plugins: [listEntry('98.0.0'), listEntry(NEWER)] }) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-invalid' });
    });

    it('PLUGINS-16: a list over 1 MiB is refused as too large, however it is signed', async () => {
        const t = rig();
        t.publish({ list: Buffer.alloc(MAX_LIST_BYTES + 1, 'x') });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'too-large' });
        expect(fs.existsSync(STATE_FILE())).toBe(false);
    });

    it('PLUGINS-16: an expired list is refused by this PC’s clock, and nothing is kept', async () => {
        const t = rig();
        t.publish();
        t.clock.now = Date.parse('2027-03-01T00:00:00Z');
        expect(await t.read()).toEqual({ kind: 'expired' });
        expect(fs.existsSync(STATE_FILE())).toBe(false);
    });

    it('PLUGINS-16: a statement of a lower serial than the updater saw is refused, the list not fetched', async () => {
        const t = rig();
        t.publish({ statementSerial: 2 });
        /* the updater verified serial 3 earlier: the shared record holds it */
        t.record.raise({ serial: 3, sha256: 'b'.repeat(64) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(asked(t.net.requests)).not.toContain('plugin-list.json');
    });

    it('PLUGINS-16: a statement the list verified raises the record the updater reads', async () => {
        const t = rig();
        t.publish({ statementSerial: 4 });
        await t.read();
        expect(t.record.seen()?.serial).toBe(4);
    });

    it('PLUGINS-16: the build’s own statement is the floor of the record', async () => {
        const t = rig();
        t.publish({ statementSerial: 2 });
        const floor = { serial: 5, sha256: 'c'.repeat(64) };
        expect(await t.read({ floor })).toEqual({ kind: 'refused', reason: 'statement-older' });
    });

    it('UPDATES-35: the floor built into the app, the updater’s too, refuses a statement below it on a fresh install', async () => {
        const t = rig();
        t.publish({ statementSerial: BUILT_IN_STATEMENT_FLOOR.serial - 1 });
        const floor = BUILT_IN_STATEMENT_FLOOR;
        expect(await t.read({ floor })).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(t.record.seen()).toBeNull();
    });

    it('UPDATES-35: the floor’s own statement, offered after a higher serial was seen, is older', async () => {
        const t = rig();
        const floor = { serial: 2, sha256: sha256Hex(statementFile(2, t.release.publicKey)) };
        t.record.raise({ serial: 3, sha256: 'b'.repeat(64) });
        t.publish({ statementSerial: 2 });
        expect(await t.read({ floor })).toEqual({ kind: 'refused', reason: 'statement-older' });
    });

    it('UPDATES-35: at the floor’s serial the floor’s statement is taken, another seen there is refused', async () => {
        const t = rig();
        const floor = { serial: 2, sha256: sha256Hex(statementFile(2, t.release.publicKey)) };
        t.record.raise({ serial: 2, sha256: 'b'.repeat(64) });
        t.publish({ statementSerial: 2 });
        expect((await t.read({ floor })).kind).toBe('current');
        t.publish({ statementSerial: 2, named: newKey() });
        expect(await t.read({ floor })).toEqual({ kind: 'refused', reason: 'statement-older' });
    });

    it('PLUGINS-16: a lower pair is old, the same list again is current, other bytes at the same pair are refused, a higher pair is taken', async () => {
        const t = rig();
        const second = listBytes({ sequence: 2 });
        t.publish({ list: second });
        expect((await t.read()).kind).toBe('current');

        t.publish({ list: listBytes({ sequence: 1 }) });
        expect(await t.read()).toEqual({ kind: 'old' });

        t.publish({ list: second });
        expect((await t.read()).kind).toBe('current');

        t.publish({ list: listBytes({ sequence: 2, plugins: [listEntry('98.0.0')] }) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-conflict' });

        t.publish({ list: listBytes({ sequence: 3 }) });
        expect(await t.read()).toMatchObject({ kind: 'current', sequence: 3 });
    });

    it('PLUGINS-16: a statement naming a new key starts a new count at any sequence', async () => {
        const t = rig();
        t.publish({ list: listBytes({ sequence: 9 }) });
        await t.read();
        t.publish({ statementSerial: 2, named: newKey(), list: listBytes({ sequence: 1 }) });
        expect(await t.read()).toMatchObject({ kind: 'current', sequence: 1 });
    });

    it('PLUGINS-16: a list lost to the network is unreachable and changes nothing', async () => {
        const t = rig();
        const out = await t.read();
        expect(out).toMatchObject({ kind: 'unreachable' });
        expect(fs.existsSync(STATE_FILE())).toBe(false);
        expect(t.net.requests).toHaveLength(1);
    });

    const named = (name: string) => ({
        ...listEntry(NEWER),
        manifest: { ...PIN.manifest, version: NEWER, name },
    });
    /* the first game's builds, the first of them renamed: words the manifest schema lets through */
    const withBuildName = (name: string) => {
        const [first, ...rest] = PIN.manifest.games;
        const [build, ...builds] = first?.builds ?? [];
        if (!first || !build) throw new Error('the index plugin has no build to rename');
        return {
            ...listEntry(NEWER),
            manifest: {
                ...PIN.manifest,
                version: NEWER,
                games: [{ ...first, builds: [{ ...build, name }, ...builds] }, ...rest],
            },
        };
    };
    const entryCases: Array<[string, unknown, string]> = [
        [
            'an id the index does not hold',
            listEntry(NEWER, { id: 'not-in-the-index' }),
            'unknown-plugin',
        ],
        [
            'a URL of another shape',
            listEntry(NEWER, { url: 'https://example.com/a.zip' }),
            'bad-entry',
        ],
        ['an extra key', { ...listEntry(NEWER), extra: 'x' }, 'bad-entry'],
        [
            'a manifest of another version than the entry',
            listEntry(NEWER, { manifest: PIN.manifest }),
            'bad-entry',
        ],
        ["a name over the manifest's own limit", named('x'.repeat(81)), 'bad-entry'],
        ['a name with a line break', named('two\nlines'), 'bad-entry'],
        ['a build name with a right-to-left mark', withBuildName('a‮b'), 'bad-text'],
        ['a build name that ends in a space', withBuildName('game.exe '), 'bad-text'],
    ];
    it.each(entryCases)(
        'PLUGINS-16: an entry with %s is left out on its own, and the list is still the current one',
        async (_what, entry, reason) => {
            const t = rig();
            t.publish({ list: listBytes({ plugins: [entry] }) });
            const out = await t.read();
            expect(out).toMatchObject({ kind: 'current', listed: [], skipped: [{ reason }] });
        },
    );

    it('PLUGINS-16: a name of the longest length the manifest allows is kept', async () => {
        const t = rig();
        t.publish({ list: listBytes({ plugins: [named('x'.repeat(80))] }) });
        const out = await t.read();
        expect(out).toMatchObject({ kind: 'current', skipped: [] });
    });

    it('PLUGINS-16: an entry that names another size or an extra key is another shape', async () => {
        const t = rig();
        t.publish({
            list: listBytes({
                plugins: [{ ...listEntry(NEWER), extra: 'x' }],
            }),
        });
        const out = await t.read();
        expect(out).toMatchObject({
            kind: 'current',
            listed: [],
            skipped: [{ reason: 'bad-entry' }],
        });
    });
});

describe('the highest pair seen is kept (PLUGINS-17)', () => {
    it('PLUGINS-17: a fresh PC has no state, and the first list sets it with its sha256 and time', async () => {
        const t = rig();
        expect(fs.existsSync(STATE_FILE())).toBe(false);
        const bytes = t.publish({ list: listBytes({ sequence: 7 }) });
        await t.read();
        const state: unknown = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
        expect(state).toMatchObject({ statementSerial: 1, sequence: 7, checkedAt: START });
        expect(fs.readFileSync(path.join(dir, 'plugin-list.json'))).toEqual(bytes);
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.new'))).toEqual([]);
    });

    it('PLUGINS-17: a list below the pair is refused after a restart too, and its entries stay known', async () => {
        const t = rig();
        t.publish({ list: listBytes({ sequence: 5 }) });
        await t.read();
        /* a restart: a new record and nothing in memory but the files */
        const kept = loadKeptList(dir, KNOWN_PLUGINS, t.record);
        expect(kept?.listed.map(l => l.entry.version)).toEqual([NEWER]);
        t.publish({ list: listBytes({ sequence: 4, plugins: [listEntry('50.0.0')] }) });
        const again = updateStatementRecord(path.join(dir, 'update'));
        expect(await t.read({ record: again })).toEqual({ kind: 'old' });
        expect(
            loadKeptList(dir, KNOWN_PLUGINS, t.record)?.listed.map(l => l.entry.version),
        ).toEqual([NEWER]);
    });

    it('PLUGINS-17: a state that cannot be read refuses the list, says so and is never reset', async () => {
        const t = rig();
        t.publish();
        fs.writeFileSync(STATE_FILE(), '{ not json');
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'state-unreadable' });
        expect(fs.readFileSync(STATE_FILE(), 'utf8')).toBe('{ not json');
        expect(t.net.requests).toEqual([]);
        expect(() => loadKeptList(dir, KNOWN_PLUGINS, t.record)).toThrow();
    });

    it('PLUGINS-17: a refused list leaves the kept pair and list as they were', async () => {
        const t = rig();
        t.publish({ list: listBytes({ sequence: 2 }) });
        await t.read();
        const before = fs.readFileSync(STATE_FILE(), 'utf8');
        t.publish({
            list: listBytes({ sequence: 3, plugins: [listEntry('97.0.0')] }),
            listKey: newKey(),
        });
        expect((await t.read()).kind).toBe('refused');
        expect(fs.readFileSync(STATE_FILE(), 'utf8')).toBe(before);
        expect(
            loadKeptList(dir, KNOWN_PLUGINS, t.record)?.listed.map(l => l.entry.version),
        ).toEqual([NEWER]);
    });

    it('PLUGINS-17: a kept list that is not the one the state names is not trusted', async () => {
        const t = rig();
        t.publish();
        await t.read();
        fs.writeFileSync(
            path.join(dir, 'plugin-list.json'),
            listBytes({ plugins: [listEntry('1000.0.0')] }),
        );
        expect(loadKeptList(dir, KNOWN_PLUGINS, t.record)).toBeNull();
    });

    it('PLUGINS-17: the state is written before an entry is read, so an entry that throws still leaves it', async () => {
        const t = rig();
        t.publish();
        const poisoned = new Proxy([...KNOWN_PLUGINS], {
            get(target, prop, receiver) {
                if (prop === 'map') throw new Error('an entry was being read');
                const value: unknown = Reflect.get(target, prop, receiver);
                return value;
            },
        });
        await expect(t.read({ index: poisoned })).rejects.toThrow('an entry was being read');
        expect(fs.existsSync(STATE_FILE())).toBe(true);
    });
});
