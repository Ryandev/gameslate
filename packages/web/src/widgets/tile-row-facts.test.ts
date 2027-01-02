import type { CollectibleEntry, CollectibleSet, GameManifest, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { entryPlaceName } from './checklist-rows.js';
import { tileRowFacts } from './tile-row-facts.js';

/* ITEMS-106: a tapped tile shows the facts of the list row with its id, under the row's spoiler rules */

const ROW: CollectibleEntry = {
    id: 'ring',
    name: 'Iron Ring',
    collectedBy: { flag: 'ring' },
    where: 'In the cellar.',
    needs: [['A key']],
    needItems: ['key'],
    reward: 'Raises defence.',
};
const setOf = (
    entries: CollectibleEntry[],
    over: Partial<CollectibleSet> = {},
): CollectibleSet => ({
    id: 'things',
    title: 'Things',
    noun: 'thing',
    factLabels: 'thing',
    entries,
    ...over,
});

const facts = (
    sets: CollectibleSet[],
    opts: { level?: SpoilerLevel; flags?: Record<string, boolean>; itemId?: string } = {},
) =>
    tileRowFacts({
        catalogue: { collectibles: sets },
        itemId: opts.itemId ?? 'ring',
        state: state({ flags: { ring: false, open: false, ...opts.flags } }),
        scope: scopeAt(opts.level ?? 'all'),
    });

describe('ITEMS-106: the facts of the row a tile names', () => {
    it('gives the row’s where, needs and reward, and the list’s own labels', () => {
        expect(facts([setOf([ROW], { factLabels: 'thing' })])).toEqual({
            labels: 'thing',
            where: 'In the cellar.',
            needsText: 'A key',
            needItems: ['key'],
            reward: 'Raises defence.',
        });
    });

    it('gives a card nothing from a list that says no factLabels, or says quest (ITEMS-106)', () => {
        expect(facts([setOf([ROW], { factLabels: undefined })])).toBeUndefined();
        expect(facts([setOf([ROW], { factLabels: 'quest' })])).toBeUndefined();
        expect(facts([setOf([ROW], { factLabels: 'thing' })])?.where).toBe('In the cellar.');
    });

    it('reads a choice of who can use it as "Ryu or Scias", without dashes (ITEMS-108)', () => {
        const choice = { ...ROW, needs: [['Ryu'], ['Scias']] };
        expect(facts([setOf([choice])])?.needsText).toBe('Ryu or Scias');
        const both = { ...ROW, needs: [['Ryu', 'Nina'], ['Scias']] };
        expect(facts([setOf([both])])?.needsText).toBe('Ryu · Nina or Scias');
    });

    it('finds the row in whichever list holds it', () => {
        const other = setOf([{ id: 'x', name: 'X' }], { id: 'others' });
        expect(facts([other, setOf([ROW], { factLabels: 'thing' })])?.labels).toBe('thing');
    });

    it('says nothing with no row of that id, and nothing of a row with no facts', () => {
        expect(facts([setOf([ROW])], { itemId: 'nope' })).toBeUndefined();
        expect(facts([setOf([{ id: 'ring', name: 'Iron Ring' }])])).toBeUndefined();
        expect(facts([])).toBeUndefined();
    });

    it('says nothing of a row its `when` leaves out of the list', () => {
        const gated = { ...ROW, when: { flag: 'open' } };
        expect(facts([setOf([gated])])).toBeUndefined();
        expect(facts([setOf([gated])], { flags: { open: true } })?.where).toBe('In the cellar.');
    });

    it('says nothing of a row the spoiler level keeps back, until it is found or safe', () => {
        const held = { ...ROW, revealWhen: { flag: 'never' } };
        /* the level that shows every name reveals it */
        expect(facts([setOf([held])], { level: 'all' })?.where).toBe('In the cellar.');
        /* a lower level keeps it back while it is not found */
        expect(facts([setOf([held])], { level: 'left' })).toBeUndefined();
        expect(facts([setOf([held])], { level: 'left', flags: { ring: true } })?.where).toBe(
            'In the cellar.',
        );
    });

    it('says nothing of a row whose only hold is an area not visited (SPOILERS-07), until it is', () => {
        const manifest = {
            locations: { fire: { name: 'Fire Temple' } },
        } as unknown as GameManifest;
        const placed = { ...ROW, locationName: 'Fire Temple', revealWhen: { flag: 'seen' } };
        const at = (visited: string[]) =>
            tileRowFacts({
                catalogue: { collectibles: [setOf([placed])] },
                itemId: 'ring',
                state: state({ flags: { ring: false, seen: true } }),
                scope: scopeAt('left', { manifest, visited }),
                placeName: entryPlaceName(manifest),
            });
        expect(at([])).toBeUndefined();
        expect(at(['fire'])?.where).toBe('In the cellar.');
    });
});

describe('ITEMS-107: a list may hold a row for each stage of one item; the card takes the one shown now', () => {
    const stage = (
        id: string,
        where: string,
        when?: CollectibleEntry['when'],
    ): CollectibleEntry => ({
        ...ROW,
        id,
        item: 'ring',
        where,
        ...(when ? { when } : {}),
    });
    const first = stage('ring_1', 'First stage.', { not: { flag: 'open' } });
    const second = stage('ring_1_1', 'Second stage.', { flag: 'open' });

    it('takes the second row when the first no longer applies', () => {
        expect(facts([setOf([first, second])], { flags: { open: true } })?.where).toBe(
            'Second stage.',
        );
        expect(facts([setOf([first, second])])?.where).toBe('First stage.');
    });
    it('takes the first in list order when both apply', () => {
        const first = stage('ring_a', 'A.', { flag: 'open' });
        const second = stage('ring_b', 'B.', { flag: 'open' });
        expect(facts([setOf([first, second])], { flags: { open: true } })?.where).toBe('A.');
        expect(facts([setOf([second, first])], { flags: { open: true } })?.where).toBe('B.');
    });
    it('a row with no `item` is the item of its own id, as before', () => {
        const plain = { ...ROW, id: 'ring_9' };
        expect(facts([setOf([plain])], { itemId: 'ring_9' })?.where).toBe('In the cellar.');
        expect(facts([setOf([plain])])).toBeUndefined();
    });
    it('skips a row the level keeps back and takes the next that shows', () => {
        const held = { ...first, when: undefined, revealWhen: { flag: 'never' } };
        const safe = { ...second, revealWhen: { flag: 'open' } };
        const at = (rows: CollectibleEntry[]) =>
            facts([setOf(rows)], { level: 'left', flags: { open: true } })?.where;
        expect(at([held])).toBeUndefined();
        expect(at([held, safe])).toBe('Second stage.');
    });
});
