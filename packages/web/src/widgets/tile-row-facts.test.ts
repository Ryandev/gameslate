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

    it('is a quest’s labels when the list says nothing', () => {
        expect(facts([setOf([ROW])])?.labels).toBeUndefined();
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
