import { describe, expect, it } from 'vitest';
import { findFullFeature } from '../full-list/full-list.js';
import type { Features } from '../support-features-schema.js';
import { countProblem, type RecordedCount } from '../support-count-schema.js';
import { builtCatalogue, builtSample } from '../testing/sample-built.js';
import type { Catalogue } from '../../catalogue/catalogue.js';
import { guardNotNull } from '../../guard.js';
import type { MapLandmark } from '../../registry.js';
import type { CatalogueMission } from '../../catalogue/missions.js';
import { NOT_IN_GAME } from '../full-list/not-in-game.js';
import {
    compareWithFullCount,
    countFullList,
    fightsByChanceProblems,
    recordedCount,
    uncheckedMarks,
} from './count-full.js';
import { COUNTED_FROM_PACK, COUNTED_WITH_MAPS } from './counted-ids.js';
import type { FoundCounts } from './count-input.js';

/* What code counts of the full list, and a record against it (SUPPORT-50, SUPPORT-51). */

const theme = { logo: 'logo', tabIcons: { map: 'map_tab', chat: 'nowhere' } };
/* a manual with the page kinds the count reads */
const manualOfAll: Catalogue['manual'] = {
    sections: [
        { id: 'who', title: 'Who', kind: 'people', ref: 'who' },
        { id: 'ways', title: 'Ways on', kind: 'obstacles', ref: 'ways' },
    ],
};
const count = (): FoundCounts =>
    countFullList({ catalogue: builtCatalogue(), theme, built: builtSample() });

describe('the count of the full list', () => {
    it.each<[string, number, string[]]>([
        ['map.bosses', 2, []],
        ['map.bossPictures', 1, ['Ghost King']],
        ['map.peoplePictures', 1, ['Old man']],
        ['map.itemPictures', 1, ['Chest, The Keep', 'Chest, The Keep (2)', 'Coin Chest, The Keep']],
        ['map.holds', 1, ['Chest, The Keep', 'Chest, The Keep (2)']],
        ['map.tapExit', 2, ['A hole, The Keep']],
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
        ['missions.rewards', 1, ['Feed the cat']],
        ['missions.hiddenUntilReached', 3, ['Open', 'Early', 'Fetch the oar', 'Feed the cat']],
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

    describe('SUPPORT-65: a person whose pin changes its name once met is one person', () => {
        const peopleWith = (extra: MapLandmark[]) => {
            const built = builtSample();
            const layer = built.locations['keep']?.map?.layers[0];
            guardNotNull(layer, 'the sample has a keep floor');
            layer.landmarks.push(...extra);
            return countFullList({ catalogue: builtCatalogue(), built })['map.people'];
        };
        const seller = (id: string, label: string, hiddenWhen: MapLandmark['hiddenWhen']) => ({
            id,
            label,
            kind: 'npc' as const,
            world: [5, 0, 5] satisfies MapLandmark['world'],
            hiddenWhen,
        });
        const met = { flag: 'met' };

        it('a plain word before the meeting and the name after, at one spot, are one', () => {
            const found = peopleWith([
                seller('m1', 'Shop', met),
                seller('m2', 'Gareth', { not: met }),
            ]);
            expect(found).toEqual({ have: 3, listed: 3, missing: [] });
        });

        it('two sellers, each a Shop before the meeting, stay two, whichever pin is listed first', () => {
            const second = { flag: 'met2' };
            const found = peopleWith([
                seller('m1', 'Shop', met),
                seller('m2', 'Gareth', { not: met }),
                { ...seller('m3', 'Shop', second), world: [9, 0, 5] },
                { ...seller('m4', 'Hanna', { not: second }), world: [9, 0, 5] },
            ]);
            expect(found).toEqual({ have: 4, listed: 4, missing: [] });
            const named = peopleWith([
                { ...seller('n2', 'Gareth', { not: met }), world: [5, 0, 5] },
                seller('n1', 'Shop', met),
                { ...seller('n4', 'Hanna', { not: second }), world: [9, 0, 5] },
                { ...seller('n3', 'Shop', second), world: [9, 0, 5] },
            ]);
            expect(named?.listed).toBe(4);
        });

        it('two people at one spot whose conditions do not shut each other out stay two', () => {
            const found = peopleWith([
                seller('m1', 'Shop', { flag: 'a' }),
                seller('m2', 'Gareth', { flag: 'b' }),
            ]);
            expect(found?.listed).toBe(4);
        });

        it('two people side by side, each with a condition, stay two', () => {
            const found = peopleWith([
                seller('m1', 'Shop', met),
                { ...seller('m2', 'Gareth', { not: met }), world: [9, 0, 5] },
            ]);
            expect(found?.listed).toBe(4);
        });
    });

    it('SUPPORT-50: a list on the Map is out of the rows that say a place, and the rest are told', () => {
        expect(count()['missions.collectiblesOnMap']).toEqual({
            have: 1,
            listed: 2,
            missing: ['Coins: Shelf'],
            leftOut: 1,
        });
    });

    it('SUPPORT-50: a place taken off a row moves it to those left out, never out of sight', () => {
        const built = builtSample();
        const coins = [
            { id: 'k1', name: 'First', pinId: 's1' },
            { id: 'k2', name: 'Last' },
        ];
        built.lists = new Map([
            ['lists.json', { sets: { coins: [...coins, { id: 'k3', name: 'Shelf' }] } }],
        ]);
        const found = countFullList({ catalogue: builtCatalogue(), built });
        const now = found['missions.collectiblesOnMap'];
        expect(now).toEqual({ have: 1, listed: 1, missing: [], leftOut: 2 });
        const entry = { state: 'yes' as const, seen: 'a run', count: { have: 1, of: 1 } };
        const says = (count: RecordedCount) =>
            compareWithFullCount(
                {
                    features: { 'missions.collectiblesOnMap': { ...entry, count } },
                    notInGameReasons: {},
                },
                found,
                () => true,
            ).problems;
        expect(says({ have: 1, of: 1 }).join()).toContain(
            'says 0 are left out, but the code leaves out 2',
        );
        expect(says({ have: 1, of: 1, leftOut: 2 })).toEqual([]);
    });

    it('SUPPORT-50: a quest is named from the start unless its reveal, its section or the page waits', () => {
        const waits = { flag: 'later' };
        const holds = { not: { flag: 'later' } };
        const quest = (title: string, more: Partial<CatalogueMission>): CatalogueMission => ({
            id: title,
            title,
            group: 'side',
            done: { flag: 'done' },
            ...more,
        });
        const missions = [
            quest('Plain', {}),
            quest('Told at once', { revealWhen: holds }),
            quest('In an open section', { section: 'Town' }),
            quest('Waits', { revealWhen: waits }),
            quest('Waits with its section', { section: 'Tower' }),
            quest('Not on the page', { availableWhen: waits }),
            quest('Not in the list', { when: waits }),
        ];
        const missionSections = [
            { section: 'Town', revealWhen: holds },
            { section: 'Tower', revealWhen: waits },
        ];
        const { walkthrough: _none, ...base } = builtCatalogue();
        const found = countFullList({ catalogue: { ...base, missions, missionSections } });
        expect(found['missions.hiddenUntilReached']).toEqual({
            have: 4,
            listed: 7,
            missing: ['Plain', 'Told at once', 'In an open section'],
        });
    });

    it('SUPPORT-50: a condition the pack tells by name is read like any other', () => {
        const walkthrough = {
            chapters: [
                { id: 'one', title: 'First', steps: [] },
                { id: 'two', title: 'Second', steps: [], revealWhen: { ref: 'later' } },
            ],
        };
        const catalogue = {
            ...builtCatalogue(),
            missions: [],
            walkthrough,
            conditions: { later: { flag: 'later' } },
        };
        const found = countFullList({ catalogue });
        expect(found['missions.hiddenUntilReached']).toMatchObject({ have: 1, listed: 1 });
    });

    it('SUPPORT-50: a boss in the enemy list and in a Bosses section is one boss, with the picture of either', () => {
        const entries = [
            { id: 'k', title: 'Ghost King', icon: 'boat' },
            { id: 'b', title: 'Bat', icon: 'nowhere' },
            { id: 'd', title: 'Deep One', icon: 'boat' },
        ];
        const section = { id: 'bosses', title: 'Bosses', entries };
        const { actorNotes: _filters, ...base } = builtCatalogue();
        const found = (catalogue: Catalogue) =>
            countFullList({
                catalogue: { ...catalogue, reference: [section] },
                built: builtSample(),
            });
        const filtered = found(builtCatalogue());
        expect(filtered['ref.bosses']).toMatchObject({ have: 4, listed: 4 });
        expect(filtered['ref.bossPictures']).toEqual({ have: 4, listed: 4, missing: [] });
        expect(filtered['ref.enemies']?.have).toBe(1);
        /* with no filter to say who is a boss, the section does */
        const plain = found(base);
        expect(plain['ref.bosses']?.listed).toBe(3);
        expect(plain['ref.enemies']?.listed).toBe(2);
        expect(plain['ref.enemyPictures']?.listed).toBe(2);
    });

    const undeclared = (reference: Catalogue['reference'], built = builtSample()) =>
        countFullList({
            catalogue: { ...builtCatalogue(), actorNotes: { file: 'notes/foes.json' }, reference },
            built,
        });
    const FOE_IDS = ['ref.enemies', 'ref.enemyPictures', 'ref.enemyStats', 'ref.enemyPlaces'];

    it('SUPPORT-50: enemies the pack declares no list for have no page, and keep their pictures on the Map', () => {
        const [listed, bare] = [count(), undeclared([])];
        for (const id of FOE_IDS) {
            expect(listed[id]?.have, id).toBeGreaterThan(0);
            expect(bare[id], id).toMatchObject({ have: 0, listed: 4 });
        }
        expect(listed['ref.enemyDrops']?.have).toBe(1);
        expect(bare['ref.enemyDrops']).toMatchObject({ have: 0, listed: 1 });
        expect(bare['ref.bosses']).toEqual({ have: 0, listed: 0, missing: [] });
        expect(bare['map.enemyPictures']?.have).toBeGreaterThan(0);
    });

    it("SUPPORT-50: an enemy of an undeclared list has the page the pack wrote for it, with that page's picture", () => {
        const entries = [
            { id: 'i', title: 'Imp', icon: 'boat' },
            { id: 'b', title: 'Big Bat' },
        ];
        const built = builtSample();
        built.actorNotes = {
            imp: { name: 'Imp' },
            big_bat: { tip: 'Duck.' },
            eel: { tip: 'Run.' },
        };
        const found = undeclared([{ id: 'beasts', title: 'Creatures', entries }], built);
        /* a card with no name has its page's; one with neither is nobody to count */
        expect(found['ref.enemies']).toEqual({ have: 2, listed: 2, missing: [] });
        expect(found['ref.enemyPictures']).toEqual({ have: 1, listed: 2, missing: ['Big Bat'] });
        /* what a page of the pack's own says of them no code can tell */
        expect(found).not.toHaveProperty(['ref.enemyStats']);
        /* a boss's page has its own picture, not the one of the Map's card */
        const crab = [{ id: 'k', title: 'Big Crab', icon: 'nowhere' }];
        const bosses = undeclared([{ id: 'bosses', title: 'Bosses', entries: crab }]);
        expect(bosses['ref.bosses']).toMatchObject({ have: 1, listed: 1 });
        expect(bosses['ref.bossPictures']?.missing).toEqual(['Big Crab']);
    });

    it('SUPPORT-50: a collectible opens the Map only when a built map holds its pin', () => {
        const rows = (entries: NonNullable<Catalogue['collectibles'][number]['entries']>) => ({
            ...builtCatalogue(),
            collectibles: [{ id: 'coins', title: 'Coins', noun: 'coin', entries }],
        });
        const id = 'missions.collectiblesOnMap';
        const placed = rows([
            { id: 'a', name: 'First', pinId: 'c1' },
            { id: 'b', name: 'Second', pinId: 'gone' },
        ]);
        const found = countFullList({ catalogue: placed, built: builtSample() });
        expect(found[id]).toEqual({ have: 1, listed: 2, missing: ['Coins: Second'] });
        /* with no maps nobody knows, and it is named as not checked */
        const bare = countFullList({ catalogue: placed });
        expect(bare).not.toHaveProperty([id]);
        const features: Features = { [id]: { state: 'yes', seen: 'a run' } };
        expect(uncheckedMarks({ features, featureList: 2 }, bare).needMaps).toEqual([id]);
        const unpinned = rows([{ id: 'a', name: 'First', where: 'In the keep' }]);
        expect(countFullList({ catalogue: unpinned })[id]?.listed).toBe(1);
    });

    it('SUPPORT-50: a list is opened by a count only when Items draws that count', () => {
        const coins = { id: 'coins', label: 'Coins' };
        const catalogue = (more: Partial<Catalogue>): Catalogue => ({
            ...builtCatalogue(),
            counters: [{ ...coins, opens: { checklist: 'coins' } }],
            counterRow: [],
            inventoryLayouts: [],
            ...more,
        });
        const have = (more: Partial<Catalogue>) =>
            countFullList({ catalogue: catalogue(more) })['items.countOpensList']?.have;
        expect(have({})).toBe(0);
        expect(have({ counterRow: [{ kind: 'count', counter: 'coins' }] })).toBe(1);
        /* the set that names its own counter, the same */
        const totalled = {
            counters: [coins],
            collectibles: builtCatalogue().collectibles.map(s => ({ ...s, counter: 'coins' })),
        };
        expect(have(totalled)).toBe(0);
        expect(have({ ...totalled, counterRow: [{ kind: 'count', counter: 'coins' }] })).toBe(1);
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
    const compare = (features: Features, isHeld = true, why: Record<string, string> = {}) =>
        compareWithFullCount({ features, notInGameReasons: why }, count(), () => isHeld);
    const seen = 'a run';

    it.each<[string, Features[string], string]>([
        ['map.tapExit', { state: 'yes', seen }, '"partial" at most'],
        ['map.tapExit', { state: 'yes', seen, count: { have: 3, of: 3 } }, 'the code finds 2'],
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
            'map.tapExit': { state: 'partial', count: { have: 2, of: 3 } },
            'look.logo': { state: 'yes', seen },
            'map.rivals': { state: 'na' },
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
        const bosses = { features: marked, notInGameReasons: {} };
        expect(compareWithFullCount(bosses, none, () => false).notes).toEqual([]);
        expect(compareWithFullCount(bosses, none, () => true).problems).toHaveLength(1);
    });

    it('SUPPORT-51: refuses "not in this game" for what the code lists', () => {
        const na = (id: string, words: string, isHeld = true) =>
            compare({ [id]: { state: 'na' } }, isHeld, { [id]: words });
        const { noBosses, nobodyToMeet, noPicture, noNumbers } = NOT_IN_GAME;
        expect(na('ref.bosses', noBosses.says).problems).toEqual([
            'ref.bosses is "na", but the code finds 2',
        ]);
        expect(na('map.people', nobodyToMeet.says).problems).toHaveLength(1);
        /* they are there and lack it: refused only when one has it */
        expect(na('map.peoplePictures', noPicture.says).problems).toHaveLength(1);
        expect(na('ref.enemyStats', noNumbers.says).problems).toHaveLength(1);
        const none = { 'ref.enemyStats': { have: 0, listed: 4, missing: ['A', 'B', 'C', 'D'] } };
        const record: Features = { 'ref.enemyStats': { state: 'na' } };
        const why = { 'ref.enemyStats': noNumbers.says };
        expect(
            compareWithFullCount({ features: record, notInGameReasons: why }, none, () => true),
        ).toEqual({ problems: [], notes: [] });
        /* an older record is told, as ever */
        expect(na('ref.enemyStats', 'all too easy', false)).toMatchObject({ problems: [] });
        expect(na('ref.enemyStats', 'all too easy', false).notes).toHaveLength(1);
    });

    it('SUPPORT-51: fights by chance are refused where a built map marks an enemy, whatever the Manual lists', () => {
        const ids = ['map.enemies', 'map.enemyPictures', 'map.enemyTips', 'map.enemyHealthBars'];
        const says = NOT_IN_GAME.fightsByChance.says;
        const file = {
            features: Object.fromEntries(ids.map(id => [id, { state: 'na' as const }])),
            notInGameReasons: Object.fromEntries(ids.map(id => [id, says])),
        };
        /* the Manual's list has enemies with pictures: that says nothing of the Map */
        expect(compareWithFullCount(file, count(), () => true).problems).toEqual([]);
        const built = builtSample();
        expect(fightsByChanceProblems(file, built)).toEqual([]);
        expect(fightsByChanceProblems(file, undefined)).toEqual([]);
        built.locations['keep']?.map?.layers[0]?.landmarks.push({
            id: 'e1',
            label: 'Imp',
            kind: 'enemy',
            world: [0, 0, 0],
        });
        expect(fightsByChanceProblems(file, built)).toEqual(
            ids.map(id => `${id} is "na" for "${says}", but the built maps mark an enemy: Imp`),
        );
        expect(fightsByChanceProblems({ ...file, notInGameReasons: {} }, built)).toEqual([]);
    });

    it('SUPPORT-51: names the marks nothing was compared with', () => {
        const features: Features = {
            'look.logo': { state: 'yes', seen },
            'missions.rewards': { state: 'yes', seen },
            'map.partners': { state: 'yes', seen },
            'ref.bosses': { state: 'na' },
            'look.tabIcons': { state: 'no' },
            'map.follow': { state: 'yes' },
            'map.people': { state: 'yes', seen },
        };
        const packOnly = countFullList({ catalogue: builtCatalogue(), theme });
        expect(uncheckedMarks({ features, featureList: undefined }, packOnly)).toEqual({
            needMaps: ['look.logo', 'ref.bosses'],
            uncounted: ['map.partners'],
        });
        expect(uncheckedMarks({ features, featureList: 2 }, packOnly)).toEqual({
            needMaps: ['look.logo', 'ref.bosses', 'map.people'],
            uncounted: ['map.partners'],
        });
        expect(uncheckedMarks({ features, featureList: 2 }, count()).needMaps).toEqual([]);
    });

    it('SUPPORT-51: the two lists of counted ids are the ids the count gives', () => {
        const full = { ...builtCatalogue(), manual: manualOfAll };
        const packOnly = Object.keys(countFullList({ catalogue: full, theme }));
        const withMaps = Object.keys(
            countFullList({ catalogue: full, theme, built: builtSample() }),
        );
        expect([...COUNTED_FROM_PACK].sort()).toEqual(packOnly.sort());
        expect([...COUNTED_WITH_MAPS].sort()).toEqual(
            withMaps.filter(id => !packOnly.includes(id)).sort(),
        );
    });
});
