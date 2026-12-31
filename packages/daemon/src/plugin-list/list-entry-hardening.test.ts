import { describe, expect, it } from 'vitest';
import {
    KNOWN_PLUGINS,
    KnownEntryFieldsSchema,
    type KnownEntry,
} from '../install/known-plugins.js';
import { listEntry, NEWER, PIN } from '../testing/plugin-list-release.js';
import { ListEnvelopeSchema, shownTextProblem } from './list-file.js';
import { entriesOf } from './read-list.js';

/*
 * PLUGINS-16, 16: what a list's entry may introduce (a repo only the index names) and which of
 * its manifest copy's words reach the player (all of them, plain text of at most 120 characters).
 */

const listOf = (...plugins: unknown[]) =>
    ListEnvelopeSchema.parse({
        product: 'mabel-plugin-list',
        sequence: 1,
        issuedAt: '2026-12-31T00:00:00Z',
        expires: '2027-02-28T00:00:00Z',
        plugins,
    });
const read = (entry: unknown) => entriesOf(listOf(entry), KNOWN_PLUGINS);
const urlOf = (repo: string, v: string) =>
    `https://github.com/${repo}/releases/download/v${v}/${PIN.id}-${v}.zip`;

describe("an entry may not introduce a repo the index doesn't hold (PLUGINS-16)", () => {
    it("PLUGINS-16: an entry of another repo, agreeing with itself, is left out, and the list's others stay", () => {
        const other = listEntry(NEWER, { repo: 'attacker/x', url: urlOf('attacker/x', NEWER) });
        const out = entriesOf(listOf(other), KNOWN_PLUGINS);
        expect(out.listed).toEqual([]);
        expect(out.skipped).toEqual([{ id: PIN.id, reason: 'bad-entry' }]);
        expect(read(listEntry(NEWER)).listed).toHaveLength(1);
    });

    it.each(['a/b?x=1#', 'a/b c', 'a/..', '../b', 'a/b/c', 'a', '', 'a/b\n', 'a/b%2f', '/b', 'a/'])(
        'PLUGINS-16: the repo %j is not a repo',
        repo => {
            const e = listEntry(NEWER, { repo, url: urlOf(repo, NEWER) });
            expect(KnownEntryFieldsSchema.safeParse(e).success).toBe(false);
        },
    );

    it('PLUGINS-16: every repo the index holds is a repo', () => {
        for (const k of KNOWN_PLUGINS) expect(k.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
    });
});

/* the manifest copy with `change` applied to its first game */
const withGame = (change: (g: Record<string, unknown>) => Record<string, unknown>) => {
    const [first, ...rest] = PIN.manifest.games;
    return listEntry(NEWER, {
        manifest: { ...PIN.manifest, version: NEWER, games: [change({ ...first }), ...rest] },
    });
};
const withManifest = (extra: Record<string, unknown>) =>
    listEntry(NEWER, { manifest: { ...PIN.manifest, version: NEWER, ...extra } });
const inputLabel = (label: string) =>
    withGame(g => ({ ...g, inputs: [{ label, folders: ['~/Games'] }] }));
const credit = (over: Record<string, unknown>) =>
    withManifest({ credits: [{ name: 'Someone', for: 'the maps', ...over }] });

const tricky: Array<[string, string]> = [
    ['a right-to-left override', 'a‮b'],
    ['a zero-width space', 'a​b'],
    ['a control character', 'a\u0007b'],
];
const fields: Array<[string, (text: string) => unknown, number]> = [
    ['an input location label', inputLabel, 100],
    ['the author', a => withManifest({ author: a }), 80],
    ['a credit name', name => credit({ name }), 80],
    ['a credit "for" text', f => credit({ for: f }), 160],
];

describe('every word of a manifest copy the player is shown is plain text (PLUGINS-16)', () => {
    for (const [field, make, limit] of fields) {
        it.each(tricky)(`PLUGINS-16: %s in ${field} is left out`, (_what, text) => {
            const out = read(make(text));
            expect(out.listed).toEqual([]);
            expect(out.skipped).toHaveLength(1);
        });
        it(`PLUGINS-16: ${field} over its limit of ${limit} characters is left out`, () => {
            const out = read(make('x'.repeat(limit + 1)));
            expect(out.listed).toEqual([]);
            expect(out.skipped).toHaveLength(1);
        });
        it(`PLUGINS-16: ${field} of ${limit} characters is kept`, () => {
            expect(read(make('x'.repeat(limit))).listed).toHaveLength(1);
        });
    }

    it('PLUGINS-16: the real index entries pass the same check', () => {
        const entries: readonly KnownEntry[] = KNOWN_PLUGINS;
        for (const k of entries) expect(shownTextProblem(k)).toBeNull();
    });
});
