import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLE_MAX_BYTES } from '../install/fetch-plugin.js';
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
import { newKey } from '../testing/tester-release.js';
import { keyIdOf, sha256Hex } from '../updates/signed-files.js';
import { Updater } from '../updates/updater.js';
import { listCheckDue } from './check-due.js';
import { keepList, keepListIfNotLower, updateStatementRecord } from './list-state.js';
import { loadKeptList, readPluginList, type ReadListOptions } from './read-list.js';

/*
 * PLUGINS-16, 16, 17: the shared statement record, a revoked key's list, and the checks whose
 * order no other test could see broken.
 */

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-list-keys-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const START = Date.parse('2026-12-31T12:00:00Z');
const updateDir = () => path.join(dir, 'update');
const recordDir = () => path.join(dir, 'shared');

function rig() {
    const root = newKey();
    const release = newKey();
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const clock = { now: START };
    const record = updateStatementRecord(recordDir(), updateDir());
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
    const kept = () => loadKeptList(dir, KNOWN_PLUGINS, record);
    return { root, release, routes, net, clock, record, publish, read, kept, options };
}

describe('one shared record of the newest statement (PLUGINS-16)', () => {
    it('PLUGINS-16: a running updater writing its memory back does not undo what the list recorded', async () => {
        const t = rig();
        fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'app', 'mabel.mjs'), '/* 2.3.0 */\n');
        /* open before the list is read: its memory holds no statement */
        const updater = new Updater({
            updateDir: updateDir(),
            record: t.record,
            installed: '2.3.0',
            rootKey: t.root.publicKey,
            floor: null,
            fetch: t.net.fetch,
            fetchZip: t.net.fetch,
            now: () => t.clock.now,
            isGameRead: () => false,
            restart: () => {},
        });
        t.publish({ statementSerial: 2 });
        expect((await t.read()).kind).toBe('current');
        updater.setOn(true); /* a save: the whole memory goes back to state.json */
        t.publish({ statementSerial: 1 });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'statement-older' });
        expect(t.record.seen()?.serial).toBe(2);
    });

    it('PLUGINS-16: state.json keeps its own shape, and the record is a file of its own with exact keys', async () => {
        const t = rig();
        t.publish({ statementSerial: 2 });
        await t.read();
        expect(fs.existsSync(path.join(updateDir(), 'state.json'))).toBe(false);
        const file: unknown = JSON.parse(
            fs.readFileSync(path.join(recordDir(), 'statement.json'), 'utf8'),
        );
        expect(Object.keys(file as object).sort()).toEqual(['format', 'keyId', 'serial', 'sha256']);
    });

    it('PLUGINS-16: a statement the updater saw (state.json only, older build) still floors the list', async () => {
        const t = rig();
        t.publish({ statementSerial: 1 });
        fs.mkdirSync(updateDir(), { recursive: true });
        const state = {
            format: 1,
            on: false,
            statement: { serial: 4, sha256: 'd'.repeat(64) },
            lastCheckAt: null,
            outcome: { kind: 'not-checked' },
            staged: null,
            handedOver: null,
            newestRun: null,
            holdThrough: null,
        };
        fs.writeFileSync(path.join(updateDir(), 'state.json'), JSON.stringify(state));
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'statement-older' });
    });
});

describe('a revoked key’s list is not offered (PLUGINS-16)', () => {
    it('PLUGINS-16: after a verified statement that names no key, the kept list gives nothing, and the revocation is recorded', async () => {
        const t = rig();
        t.publish();
        await t.read();
        expect(t.kept()?.listed).toHaveLength(1);
        t.publish({ statementSerial: 2, named: null, listKey: t.release });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'no-release-key' });
        expect(t.record.current()).toMatchObject({ serial: 2, keyId: null });
        expect(t.kept()).toBeNull();
        /* the same after a restart: only the files remain */
        expect(
            loadKeptList(dir, KNOWN_PLUGINS, updateStatementRecord(recordDir(), updateDir())),
        ).toBeNull();
    });

    it('PLUGINS-16: the updater road’s statement naming another key drops the list too', async () => {
        const t = rig();
        t.publish();
        await t.read();
        t.record.raise({ serial: 2, sha256: 'e'.repeat(64), keyId: keyIdOf(newKey().publicKey) });
        expect(t.kept()).toBeNull();
    });

    it('PLUGINS-16: a renewal for the same key keeps the list', async () => {
        const t = rig();
        t.publish();
        await t.read();
        t.publish({ statementSerial: 2 });
        expect((await t.read()).kind).toBe('current');
        expect(t.kept()?.listed).toHaveLength(1);
    });

    it('PLUGINS-16: a re-issued statement for the same key does not let an older list back', async () => {
        const t = rig();
        t.publish({ list: listBytes({ sequence: 5 }) });
        await t.read();
        t.publish({ statementSerial: 2, list: listBytes({ sequence: 4 }) });
        expect(await t.read()).toEqual({ kind: 'old' });
    });

    it('PLUGINS-16: a new key’s first list at sequence 1 is taken, and the list is offered again', async () => {
        const t = rig();
        t.publish({ list: listBytes({ sequence: 5 }) });
        await t.read();
        t.publish({ statementSerial: 2, named: null, listKey: t.release });
        await t.read();
        expect(t.kept()).toBeNull();
        t.publish({ statementSerial: 3, named: newKey(), list: listBytes({ sequence: 1 }) });
        expect(await t.read()).toMatchObject({ kind: 'current', sequence: 1 });
        expect(t.kept()?.listed).toHaveLength(1);
    });

    it('PLUGINS-16: an old statement after the new one is refused', async () => {
        const t = rig();
        t.publish({ statementSerial: 2, named: null, listKey: t.release });
        await t.read();
        t.publish({ statementSerial: 1 });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'statement-older' });
    });

    it('PLUGINS-17: a state kept with no key fingerprint is damaged, never read as the key’s', () => {
        const t = rig();
        const bytes = listBytes();
        keepList(dir, bytes, {
            format: 1,
            statementSerial: 1,
            releaseKeyId: '0123456789abcdef',
            sequence: 1,
            sha256: sha256Hex(bytes),
            checkedAt: START,
        });
        const file = path.join(dir, 'plugin-list-state.json');
        const { releaseKeyId: _dropped, ...without } = JSON.parse(
            fs.readFileSync(file, 'utf8'),
        ) as Record<string, unknown>;
        fs.writeFileSync(file, JSON.stringify(without));
        expect(() => t.kept()).toThrow();
    });
});

describe('what the record and the pair never allow (PLUGINS-16)', () => {
    const state = (statementSerial: number, sequence: number) => ({
        format: 1 as const,
        statementSerial,
        releaseKeyId: '0123456789abcdef',
        sequence,
        sha256: sha256Hex(Buffer.from(`${statementSerial}-${sequence}`)),
        checkedAt: START,
    });

    it('PLUGINS-16: a lower statement serial is old whatever its sequence', () => {
        const bytes = Buffer.from('a');
        keepList(dir, bytes, state(3, 1));
        expect(keepListIfNotLower(dir, bytes, state(2, 9))).toBe('old');
    });

    it('PLUGINS-16: nothing of the list is parsed or timed before its signature passes', async () => {
        const t = rig();
        t.clock.now = Date.parse('2027-06-01T00:00:00Z');
        t.publish({ listKey: newKey() });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-signature' });
        const other = rig();
        other.publish({ listKey: newKey(), list: listBytes({ product: 'mabel-windows-tester' }) });
        fs.rmSync(dir, { recursive: true, force: true });
        expect(await other.read()).toEqual({ kind: 'refused', reason: 'list-signature' });
    });
});

describe('a list’s own dates (PLUGINS-16)', () => {
    it.each([
        ['one that lives past 60 days', { expires: '2027-03-02T00:00:00Z' }],
        ['one that lives to the year 9999', { expires: '9999-12-31T00:00:00Z' }],
        ['one issued two days after this PC’s clock', { issuedAt: '2027-01-02T12:00:00Z' }],
    ])('PLUGINS-16: %s is refused as another shape', async (_what, fields) => {
        const t = rig();
        t.publish({ list: listBytes(fields) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-invalid' });
        expect(fs.existsSync(path.join(dir, 'plugin-list-state.json'))).toBe(false);
    });

    it('PLUGINS-16: a list of exactly 60 days, issued a few minutes ahead of this clock, is taken', async () => {
        const t = rig();
        t.publish({
            list: listBytes({
                issuedAt: '2026-12-31T12:05:00Z',
                expires: '2027-03-01T12:05:00Z',
            }),
        });
        expect((await t.read()).kind).toBe('current');
    });
});

describe('an entry for a newer Mabel (PLUGINS-16)', () => {
    it('PLUGINS-16: a minSdk above this core, with a key it does not know, says it needs a newer Mabel', async () => {
        const t = rig();
        const entry = {
            ...listEntry(NEWER),
            manifest: { ...PIN.manifest, version: NEWER, minSdk: '999.0.0', fromTheFuture: 1 },
        };
        t.publish({ list: listBytes({ plugins: [entry] }) });
        expect(await t.read()).toMatchObject({
            kind: 'current',
            listed: [],
            skipped: [{ id: PIN.id, reason: 'needs-newer-mabel' }],
        });
    });

    it('PLUGINS-16: another plugin contract has a reason of its own', async () => {
        const t = rig();
        const entry = {
            ...listEntry(NEWER),
            manifest: { ...PIN.manifest, version: NEWER, sdkApi: 99, fromTheFuture: 1 },
        };
        t.publish({ list: listBytes({ plugins: [entry] }) });
        expect(await t.read()).toMatchObject({ skipped: [{ reason: 'other-contract' }] });
    });

    it.each([
        ['an id of 900,000 characters', 'a'.repeat(900_000)],
        ['an id with a space', 'not in the index'],
        ['an id over 64 characters', 'a'.repeat(65)],
    ])('PLUGINS-16: %s refuses the list before it is reported', async (_what, id) => {
        const t = rig();
        t.publish({ list: listBytes({ plugins: [listEntry(NEWER, { id })] }) });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'list-invalid' });
    });

    it.each([
        ['0', 0],
        ['one past the largest bundle', BUNDLE_MAX_BYTES + 1],
        ['missing', undefined],
    ])('PLUGINS-16: a size of %s is another shape', async (_what, size) => {
        const t = rig();
        t.publish({ list: listBytes({ plugins: [listEntry(NEWER, { size })] }) });
        expect(await t.read()).toMatchObject({
            kind: 'current',
            listed: [],
            skipped: [{ reason: 'bad-entry' }],
        });
    });
});

describe('a damaged record or a refusing disk is an outcome (PLUGINS-17)', () => {
    it('PLUGINS-17: a damaged update/state.json refuses the list before any request', async () => {
        const t = rig();
        t.publish();
        fs.mkdirSync(updateDir(), { recursive: true });
        fs.writeFileSync(path.join(updateDir(), 'state.json'), '{ not json');
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'state-unreadable' });
        expect(t.net.requests).toEqual([]);
    });

    it('PLUGINS-17: a damaged statement record refuses the list before any request', async () => {
        const t = rig();
        t.publish();
        fs.mkdirSync(recordDir(), { recursive: true });
        fs.writeFileSync(path.join(recordDir(), 'statement.json'), '{ not json');
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'state-unreadable' });
        expect(t.net.requests).toEqual([]);
    });

    it('PLUGINS-17: a disk that refuses the record says so, and the list is not fetched', async () => {
        const t = rig();
        t.publish();
        fs.mkdirSync(path.join(recordDir(), 'statement.json.new'), { recursive: true });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'state-unwritable' });
        expect(asked(t.net.requests)).not.toContain('plugin-list.json');
    });

    it('PLUGINS-17: a disk that refuses the list says so, and nothing is kept', async () => {
        const t = rig();
        t.publish();
        fs.mkdirSync(path.join(dir, 'plugin-list.json.new'), { recursive: true });
        expect(await t.read()).toEqual({ kind: 'refused', reason: 'state-unwritable' });
        expect(fs.existsSync(path.join(dir, 'plugin-list-state.json'))).toBe(false);
    });

    it('PLUGINS-16: the build’s statement is said on purpose, never left out', () => {
        const t = rig();
        // @ts-expect-error `floor` is required: a caller that forgets it does not compile
        const without: ReadListOptions = { ...t.options(), floor: undefined };
        expect(without.floor).toBeUndefined();
    });
});

const asked = (requests: string[]) => requests.map(r => r.split('/').pop());

describe('a publish between the list and its signature (PLUGINS-16)', () => {
    /* serves a signature that fits no list for the first `bad` requests of it */
    function racing(bad: number) {
        const t = rig();
        t.publish();
        let sigRequests = 0;
        const fetch = (url: string) => {
            if (url.endsWith('plugin-list.json.sig') && ++sigRequests <= bad)
                return Promise.resolve(new Response('{}', { status: 200 }));
            return t.net.fetch(url);
        };
        return { t, fetch, sigs: () => sigRequests };
    }

    it('PLUGINS-16: one stale signature costs one more try, and the list is taken', async () => {
        const { t, fetch } = racing(1);
        expect((await t.read({ fetch })).kind).toBe('current');
    });

    it('PLUGINS-16: a signature that stays wrong is refused after exactly two tries', async () => {
        const { t, fetch, sigs } = racing(9);
        expect(await t.read({ fetch })).toEqual({ kind: 'refused', reason: 'list-signature' });
        expect(sigs()).toBe(2);
    });
});

describe('when a check is due (PLUGINS-17)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    it('PLUGINS-17: never checked, a day old and ahead of the clock are due; a fresh one is not', () => {
        expect(listCheckDue(null, START)).toBe(true);
        expect(listCheckDue(START - DAY, START)).toBe(true);
        expect(listCheckDue(START + 1, START)).toBe(true);
        expect(listCheckDue(START - DAY + 1, START)).toBe(false);
    });
});
