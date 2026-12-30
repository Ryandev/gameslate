import { evaluate, resolveNamedConditions, type Catalogue, type GameState } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * A count and the checklist it totals (a set's `counter`) agree on the whole, in every place: "2 of
 * 5" over a list of four rows can never be finished. A set counts for one place when its rows'
 * `when` names places. This holds only what the catalogue itself says. A list your extractor
 * writes, or a maximum the decoder reads, needs a test on the player's files: every row ticked is
 * the whole count, and none ticked is 0, for each area (Symphony of the Night's Warp Rooms could
 * read 5 of 10 with every row ticked, 2026-12-25).
 */

/** Counts that aren't of the list's rows, by set id, and why (four pieces make a heart). */
const COUNTS_SOMETHING_ELSE: Record<string, string> = {};

/** Every place a condition names. */
function placesIn(value: unknown): string[] {
    if (typeof value !== 'object' || value === null) return [];
    return Object.entries(value).flatMap(([key, child]) =>
        key === 'at' && typeof child === 'string' ? [child] : placesIn(child),
    );
}

const standingIn = (locationId: string): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId,
    position: null,
    objectives: {},
    flags: {},
});

function countProblems(input: Catalogue): string[] {
    const cat = resolveNamedConditions(input);
    return cat.collectibles.flatMap(set => {
        const max = cat.counters.find(c => c.id === set.counter)?.max;
        const { entries } = set;
        if (typeof max !== 'number' || !entries || set.localSource) return [];
        const places = [...new Set(entries.flatMap(e => placesIn(e.when)))];
        return (places.length > 0 ? places : ['anywhere']).flatMap(place => {
            const state = standingIn(place);
            const rows = entries.filter(e => !e.when || evaluate(e.when, state) !== 'unmet');
            return rows.length === max
                ? []
                : [`${set.id}: ${rows.length} rows for a count of ${max} (${place})`];
        });
    });
}

describe('comparing a count with its list', () => {
    const [first] = plugin.packs;
    if (!first) throw new Error('the plugin has no pack');
    const row = (id: string, at?: string) => ({ id, name: id, ...(at ? { when: { at } } : {}) });
    const problems = (max: number, entries: ReturnType<typeof row>[]) =>
        countProblems({
            ...first.catalogue,
            counters: [{ id: 'gems', label: 'Gems', max }],
            collectibles: [
                { id: 'gem-list', title: 'Gems', noun: 'gems', counter: 'gems', entries },
            ],
        });

    it.each([
        ['as many', 2, [row('a'), row('b')], []],
        ['a row short', 3, [row('a'), row('b')], ['gem-list: 2 rows for a count of 3 (anywhere)']],
        ['one in each place', 1, [row('a', 'cave'), row('b', 'moor')], []],
        [
            'one place short',
            2,
            [row('a', 'cave'), row('b', 'cave'), row('c', 'moor')],
            ['gem-list: 1 rows for a count of 2 (moor)'],
        ],
    ])('%s', (_, max, entries, expected) => {
        expect(problems(max, entries)).toEqual(expected);
    });
});

it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    '%s: every count is of as many as its list has',
    (_, catalogue) => {
        const isApart = (line: string) => line.slice(0, line.indexOf(':')) in COUNTS_SOMETHING_ELSE;
        expect(countProblems(catalogue).filter(p => !isApart(p))).toEqual([]);
    },
);
