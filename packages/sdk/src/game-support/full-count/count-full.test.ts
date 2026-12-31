import { describe, expect, it } from 'vitest';
import { findFullFeature } from '../full-list/full-list.js';
import type { Features } from '../support-features-schema.js';
import { countProblem } from '../support-count-schema.js';
import { builtCatalogue, builtSample } from '../testing/sample-built.js';
import { compareWithFullCount, countFullList, recordedCount } from './count-full.js';
import type { FoundCounts } from './count-input.js';

/* What code counts of the full list, and a record against it (SUPPORT-50, SUPPORT-51). */

const theme = { logo: 'logo', tabIcons: { map: 'map_tab', chat: 'nowhere' } };
const count = (): FoundCounts =>
    countFullList({ catalogue: builtCatalogue(), theme, built: builtSample() });

describe('the count of the full list', () => {
    it.each<[string, number, string[]]>([
        ['map.bosses', 2, []],
        ['map.bossPictures', 1, ['Ghost King']],
        ['map.peoplePictures', 1, ['Old man']],
        ['map.itemPictures', 1, ['Chest, The Keep', 'Chest, The Keep (2)', 'Coin Chest, The Keep']],
        ['map.holds', 1, ['Chest, The Keep', 'Chest, The Keep (2)']],
        ['map.tapExit', 1, ['A hole, The Keep']],
        ['map.pinGroups', 6, ['Lever, The Keep']],
        ['map.enemyPictures', 1, ['Bat']],
        ['ref.enemies', 2, []],
        ['ref.enemyPictures', 2, []],
        ['ref.enemyStats', 2, ['Ghost King', 'Bat']],
        ['ref.enemyDrops', 1, []],
        ['ref.enemyPlaces', 1, ['Big Crab', 'Imp', 'Bat']],
        ['ref.bosses', 2, []],
        ['ref.bossPictures', 1, ['Ghost King']],
        ['look.logo', 1, []],
        ['look.tabIcons', 1, ['inventory', 'missions', 'reference', 'chat']],
        ['missions.collectiblesOnMap', 1, ['Coins: Last']],
        ['missions.rewards', 1, ['Feed the cat']],
        ['missions.hiddenUntilReached', 0, ['Fetch the oar', 'Feed the cat']],
        ['items.countOpensList', 0, ['Coins']],
    ])('SUPPORT-50: %s has %i, and names the missing', (id, have, missing) => {
        expect(count()[id]).toEqual({ have, missing, listed: have + missing.length });
    });

    it('SUPPORT-50: with no built maps, what needs them is left uncounted and never "no"', () => {
        const found = countFullList({ catalogue: builtCatalogue(), theme });
        for (const id of ['map.bosses', 'look.logo', 'ref.bossPictures', 'missions.stepPictures'])
            expect(found).not.toHaveProperty([id]);
        /* the list is made on the player's PC: not here isn't empty */
        expect(found).not.toHaveProperty(['missions.collectiblesOnMap']);
        expect(found['missions.rewards']?.have).toBe(1);
    });

    it('SUPPORT-50: a picture that is built and that the Map would not find is missing there', () => {
        const found = count();
        expect(found['ref.enemyPictures']?.missing).toEqual([]);
        expect(found['map.enemyPictures']?.missing).toEqual(['Bat']);
    });

    it('SUPPORT-50: a live enemy is drawn by the entry it names, so a picture kept under another name is missing', () => {
        const built = builtSample();
        built.actors = new Set(['enemy-imp']);
        built.actorNotes = { imp: { name: 'Imp', picture: 'enemy-imp' } };
        const found = countFullList({ catalogue: builtCatalogue(), built });
        expect(found['ref.enemyPictures']?.have).toBe(1);
        expect(found['map.enemyPictures']?.missing).toEqual(['Imp']);
    });

    it('SUPPORT-50: every id counted is a feature of the list', () => {
        for (const id of Object.keys(count())) expect(findFullFeature(id)?.id).toBe(id);
    });

    it("SUPPORT-50: a count is written with the game's total only when the record knows one", () => {
        const def = findFullFeature('ref.bossPictures');
        const found = count()['ref.bossPictures'];
        if (!def || !found) throw new Error('not counted');
        expect(recordedCount(def, found)).toEqual({ have: 1, missing: ['Ghost King'] });
        const known = { have: 1, of: 2, from: 'the credits' };
        const written = recordedCount(def, found, known);
        expect(written).toEqual({ ...known, missing: ['Ghost King'] });
        expect(countProblem(def, { state: 'partial', count: written }, true)).toBeUndefined();
    });
});

describe('a record against the count', () => {
    const compare = (features: Features, isHeld = true) =>
        compareWithFullCount(features, count(), () => isHeld);
    const seen = 'a run';

    it.each<[string, Features[string], string]>([
        ['map.tapExit', { state: 'yes', seen }, '"partial" at most'],
        ['map.tapExit', { state: 'yes', seen, count: { have: 2, of: 2 } }, 'the code finds 1'],
        ['map.tapExit', { state: 'partial', count: { have: 1, of: 1 } }, 'finds 2'],
        ['look.tabIcons', { state: 'yes', seen }, '1 of 5'],
        [
            'ref.bossPictures',
            { state: 'yes', seen, count: { have: 1, of: 1, from: 'the credits' } },
            'Mabel alone lists 2',
        ],
    ])('SUPPORT-51: refuses %s at %j', (id, entry, words) => {
        expect(compare({ [id]: entry }).problems.join()).toContain(words);
    });

    it('SUPPORT-51: takes what is no more than the code finds, and a na', () => {
        const features: Features = {
            'map.tapExit': { state: 'partial', count: { have: 1, of: 2 } },
            'look.logo': { state: 'yes', seen },
            'map.people': { state: 'na' },
        };
        expect(compare(features)).toEqual({ problems: [], notes: [] });
    });

    it('SUPPORT-51: an id a record is not held to yet gives a note', () => {
        const { problems, notes } = compare({ 'look.tabIcons': { state: 'yes', seen } }, false);
        expect(problems).toEqual([]);
        expect(notes).toHaveLength(1);
        /* all of what Mabel lists, and no total yet: nothing to say of an older record */
        expect(compare({ 'map.bosses': { state: 'yes', seen } }, false).notes).toEqual([]);
        const none = { 'map.bosses': { have: 0, listed: 0, missing: [] } };
        const marked: Features = { 'map.bosses': { state: 'yes', seen } };
        expect(compareWithFullCount(marked, none, () => false).notes).toEqual([]);
        expect(compareWithFullCount(marked, none, () => true).problems).toHaveLength(1);
    });
});
