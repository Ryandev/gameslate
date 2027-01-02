import { spoilerKey, type Condition, type GameManifest } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { playerPlaceOf } from './spoiler-scope.js';

const catalogue = packData({
    items: [
        { id: 'bow', label: 'Fairy Bow' },
        { id: 'sword', label: 'Kokiri Sword' },
    ],
    missions: [
        {
            id: 'boss',
            title: 'Beat Phantom Ganon',
            group: 'main',
            done: { flag: 'ganon' },
            revealWhen: { flag: 'met_ganon' },
        },
    ],
}).catalogue;
const s = state({ inventory: ['sword'], flags: { ganon: false, met_ganon: false } });
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { temple: { name: 'Forest Temple' }, cellar: { name: 'Shadow Cellar' } },
    items: {},
};

describe('SPOILERS-07: the names a level keeps back', () => {
    const at = (level: 'found' | 'left' | 'all', reveals: string[] = [], visited: string[] = []) =>
        scopeAt(level, { catalogue, state: s, manifest, reveals, visited });

    it.each(['found', 'left'] as const)(
        'at %s, an item not found, a quest kept back and an area not visited',
        level => {
            const scope = at(level);
            expect(scope.namesUnseen('Use the Fairy Bow here')).toBe(true);
            expect(scope.namesUnseen('Phantom Ganon waits')).toBe(false);
            expect(scope.namesUnseen('Beat Phantom Ganon first')).toBe(true);
            expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(true);
            /* found, or where the player is, is said */
            expect(scope.namesUnseen('Swing the Kokiri Sword')).toBe(false);
            expect(scope.namesUnseen('Inside the Forest Temple')).toBe(false);
        },
    );

    it.each<[string, { visited: string[]; here?: string }, boolean]>([
        ['the player is in one of them', { visited: [], here: 'hall_1' }, false],
        ['one of them was visited', { visited: ['hall_1'] }, false],
        ['neither was', { visited: [] }, true],
    ])('SPOILERS-86: a name two areas share, when %s', (_n, { visited, here = 'temple' }, kept) => {
        const locations = {
            ...manifest.locations,
            hall_1: { name: 'Great Hall' },
            hall_2: { name: 'Great Hall' },
        };
        const scope = scopeAt('left', {
            catalogue,
            state: s,
            manifest: { ...manifest, locations },
            reveals: [],
            visited,
            here,
        });
        expect(scope.namesUnseen('What is in the Great Hall?')).toBe(kept);
        /* an area nobody has been to keeps its own name back all the same */
        expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(true);
    });

    it('SPOILERS-87: a name kept back inside a longer name told of hides nothing, through the scope', () => {
        const pans = packData({
            items: [
                { id: 'pan', label: 'Fry pan' },
                { id: 'thick', label: 'Thick fry pan' },
            ],
        }).catalogue;
        const scope = scopeAt('left', {
            catalogue: pans,
            state: state({ inventory: ['thick'] }),
            manifest,
            reveals: [],
            visited: [],
        });
        expect(scope.namesUnseen('Sells Thick fry pan')).toBe(false);
        expect(scope.namesUnseen('Sells Fry pan')).toBe(true);
        expect(scope.namesUnseen('Thick fry pan and a Fry pan')).toBe(true);
    });

    it('SPOILERS-87: one scope reads each item once, not once per list', () => {
        const pans = packData({
            items: [
                { id: 'pan', label: 'Fry pan' },
                { id: 'thick', label: 'Thick fry pan' },
            ],
        }).catalogue;
        let reads = 0;
        for (const item of pans.items) {
            Object.defineProperty(item, 'revealWhen', {
                get: () => {
                    reads += 1;
                    return undefined;
                },
            });
        }
        scopeAt('left', {
            catalogue: pans,
            state: state({ inventory: ['thick'] }),
            manifest,
            reveals: [],
            visited: [],
        });
        expect(reads).toBe(pans.items.length);
    });

    it('SPOILERS-30: the place an attract demo plays before play is no area visited', () => {
        const demo = { ...s, phase: 'title' as const };
        const scope = scopeAt('left', {
            catalogue,
            state: demo,
            manifest,
            reveals: [],
            visited: [],
            here: playerPlaceOf(demo, false),
        });
        expect(scope.namesUnseen('Inside the Forest Temple')).toBe(true);
    });

    it.each<[string, boolean]>([
        ['in play', true],
        ["in an attract demo's co-op reel, before play", false],
    ])("COOP-06: a partner's place reveals nothing, %s", (_n, played) => {
        const withPartner = state({
            ...s,
            phase: played ? 'in_stage' : 'title',
            partners: [{ player: 2, locationId: 'cellar', position: { x: 1, y: 2, z: 3 } }],
        });
        const scope = scopeAt('left', {
            catalogue,
            state: withPartner,
            manifest,
            reveals: [],
            visited: [],
            here: playerPlaceOf(withPartner, played),
        });
        expect(scope.namesUnseen('Inside the Shadow Cellar')).toBe(true);
        expect(playerPlaceOf(withPartner, true)).toBe('temple');
    });

    it.each<[string, boolean, string | undefined]>([
        ['once its run has reached play', true, 'forest'],
        ['before its run reaches play', false, undefined],
    ])('SPOILERS-30: the player is in the place a state names %s', (_n, played, here) => {
        expect(playerPlaceOf({ locationId: 'forest' }, played)).toBe(here);
    });

    it('SPOILERS-30: with no state the player is nowhere', () => {
        expect(playerPlaceOf(null, true)).toBeUndefined();
    });

    it('at level 3, nothing', () => {
        expect(at('all').namesUnseen('Use the Fairy Bow in the Shadow Cellar')).toBe(false);
    });

    it('a revealed thing and a visited area are said', () => {
        const scope = at('left', ['item:bow', 'mission:boss'], ['cellar']);
        expect(scope.namesUnseen('Use the Fairy Bow')).toBe(false);
        expect(scope.namesUnseen('Beat Phantom Ganon first')).toBe(false);
        expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(false);
    });

    it("a thing that names one is kept back with it, unless it's found", () => {
        const scope = at('left');
        expect(scope.view('chip:x', { found: 'none', kind: 'title' }, ['Fairy Bow tips'])).toBe(
            'masked',
        );
        expect(scope.view('chip:x', { found: 'met', kind: 'title' }, ['Fairy Bow tips'])).toBe(
            'shown',
        );
        expect(
            at('found').view('chip:x', { found: 'none', kind: 'title' }, ['Fairy Bow tips']),
        ).toBe('withheld');
    });
});

describe('SPOILERS-46: an area the save has reached counts as visited', () => {
    const withReach = (reachedWhen: Condition): GameManifest => ({
        ...manifest,
        locations: { ...manifest.locations, cellar: { name: 'Shadow Cellar', reachedWhen } },
    });
    const at = (m: GameManifest) =>
        scopeAt('left', { catalogue, state: s, manifest: m, reveals: [], visited: [] });

    it('names an area whose reachedWhen is met though this device never saw it', () => {
        const scope = at(withReach({ has: 'sword' }));
        expect(scope.visited.has('cellar')).toBe(true);
        expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(false);
    });

    it.each<[string, Condition]>([
        ['unmet', { has: 'bow' }],
        ['unknown', { flag: 'never_read' }],
    ])('keeps the name back while reachedWhen is %s', (_n, when) => {
        const scope = at(withReach(when));
        expect(scope.visited.has('cellar')).toBe(false);
        expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(true);
    });
});

describe('SPOILERS-84: no save read, the title keeps back what it cannot tell', () => {
    const cat = packData({
        items: [{ id: 'bow', label: 'Fairy Bow' }],
        missions: [{ id: 'rescue', title: 'Rescue Zelda', group: 'main', done: { flag: 'zelda' } }],
        walkthrough: {
            chapters: [
                {
                    id: 'c1',
                    title: 'Fire Temple',
                    steps: [{ id: 's1', title: 'Light it', text: 'Light the torch.' }],
                },
            ],
        },
        reference: [
            {
                id: 'songs',
                title: 'Songs',
                entries: [{ id: 'e1', title: 'Bolero', done: { flag: 'bolero' } }],
            },
        ],
    }).catalogue;
    const at = (level: 'found' | 'left' | 'all', phase: 'title' | 'loading' | 'in_stage') =>
        scopeAt(level, {
            catalogue: cat,
            state: state({ phase, inventoryUnread: ['bow'], flags: {} }),
        });
    const kinds = {
        item: (sc: ReturnType<typeof at>) =>
            sc.view(spoilerKey.item('bow'), { found: 'unknown', kind: 'find' }, ['Fairy Bow']),
        quest: (sc: ReturnType<typeof at>) =>
            sc.view(spoilerKey.mission('rescue'), { found: 'unknown', kind: 'title' }, []),
        step: (sc: ReturnType<typeof at>) =>
            sc.view(spoilerKey.step('s1'), { found: 'unknown', kind: 'title' }, []),
    };
    it.each(Object.entries(kinds))(
        'a %s unread is a "?" at level 2 and left out at level 1 on the title',
        (_n, view) => {
            expect(view(at('left', 'title'))).toBe('masked');
            expect(view(at('found', 'title'))).toBe('withheld');
            expect(view(at('all', 'title'))).toBe('shown');
        },
    );
    it.each(Object.entries(kinds))('a %s unread keeps today in a load and in play', (_n, view) => {
        expect(view(at('left', 'loading'))).toBe('shown');
        expect(view(at('left', 'in_stage'))).toBe('shown');
    });
    it('the AI prompt and the text checks name none of them on the title: every place that asks', () => {
        const title = at('left', 'title');
        expect(title.namesUnseen('You hold the Fairy Bow')).toBe(true);
        expect(title.namesUnseen('Go to the Fire Temple')).toBe(true);
        expect(title.namesUnseen('Rescue Zelda')).toBe(true);
        expect(title.namesUnseen('Bolero')).toBe(true);
        expect(at('left', 'loading').namesUnseen('You hold the Fairy Bow')).toBe(false);
        expect(at('all', 'title').namesUnseen('You hold the Fairy Bow')).toBe(false);
    });
});
