import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KNOWN_PLUGINS } from '../install/known-plugins.js';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import { listBytes, publishList } from '../testing/plugin-list-release.js';
import { newKey } from '../testing/tester-release.js';
import { sha256Hex } from '../updates/signed-files.js';
import {
    keepList,
    keepListIfNotLower,
    readListState,
    updateStatementRecord,
} from './list-state.js';
import { readPluginList } from './read-list.js';

/*
 * PLUGINS-17: two checks at once never lower the stored pair (a stale list served to the second
 * must not put an older list back after the first stored a newer one).
 */

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-list-conc-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const NOW = Date.parse('2026-12-31T12:00:00Z');
const stateOf = (sequence: number, bytes: Buffer) => ({
    format: 1 as const,
    statementSerial: 1,
    releaseKeyId: '0123456789abcdef',
    sequence,
    sha256: sha256Hex(bytes),
    checkedAt: NOW,
});

describe('the stored pair only goes up (PLUGINS-17)', () => {
    it('PLUGINS-17: a lower pair written after a higher one was stored is refused and leaves the files', () => {
        const newer = listBytes({ sequence: 7 });
        keepList(dir, newer, stateOf(7, newer));
        const stale = listBytes({ sequence: 5 });
        expect(keepListIfNotLower(dir, stale, stateOf(5, stale))).toBe('old');
        expect(readListState(dir)?.sequence).toBe(7);
        expect(fs.readFileSync(path.join(dir, 'plugin-list.json'))).toEqual(newer);
    });

    it('PLUGINS-17: the same pair with other bytes is a conflict, the same bytes are kept again, a higher pair is kept', () => {
        const a = listBytes({ sequence: 7 });
        expect(keepListIfNotLower(dir, a, stateOf(7, a))).toBe('kept');
        expect(keepListIfNotLower(dir, a, stateOf(7, a))).toBe('kept');
        const b = listBytes({ sequence: 7, expires: '2027-03-01T00:00:00Z' });
        expect(keepListIfNotLower(dir, b, stateOf(7, b))).toBe('conflict');
        const c = listBytes({ sequence: 8 });
        expect(keepListIfNotLower(dir, c, stateOf(8, c))).toBe('kept');
        expect(readListState(dir)?.sequence).toBe(8);
    });
});

describe('one check at a time (PLUGINS-17)', () => {
    it('PLUGINS-17: a check begun while another is held joins it: one set of requests, one stored pair', async () => {
        const root = newKey();
        const release = newKey();
        const serving = (sequence: number) => {
            const routes = new Map<string, FakeRoute>();
            publishList(routes, {
                statementKey: root,
                named: release,
                list: listBytes({ sequence }),
            });
            return fakeFetch(routes);
        };
        const net = serving(7);
        const stale = serving(5);
        let open: () => void = () => undefined;
        const gate = new Promise<void>(resolve => {
            open = resolve;
        });
        const held: typeof net.fetch = async (...args) => {
            await gate;
            return net.fetch(...args);
        };
        const options = (fetch: typeof net.fetch) => ({
            fetch,
            rootKey: root.publicKey,
            dir,
            floor: null,
            record: updateStatementRecord(path.join(dir, 'update')),
            index: KNOWN_PLUGINS,
            now: () => NOW,
        });
        const first = readPluginList(options(held));
        /* the second is given a network that would serve an older list: it must never be asked */
        const second = readPluginList(options(stale.fetch));
        open();
        const [a, b] = await Promise.all([first, second]);
        expect(a).toMatchObject({ kind: 'current', sequence: 7 });
        expect(b).toBe(a);
        expect(stale.requests).toEqual([]);
        expect(readListState(dir)?.sequence).toBe(7);
        /* once it has ended, the next check is a new one */
        expect(await readPluginList(options(stale.fetch))).toEqual({ kind: 'old' });
    });
});
