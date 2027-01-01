import type { Catalogue } from '../../catalogue/catalogue.js';
import type { MapLandmark, MapLayer } from '../../registry.js';
import type { BuiltGame } from '../full-count/count-input.js';
import { SAMPLE_PACK } from './sample-game.js';

/* A made-up game with a built map, for the counts of the full list: no real game's data. */

const pin = (id: string, more: Partial<MapLandmark>): MapLandmark => ({
    id,
    label: id,
    world: [0, 0, 0],
    kind: 'poi',
    ...more,
});

const VIEW = { viewBox: [100, 100] satisfies [number, number], hysteresisMs: 0 };

const floor = (id: string, landmarks: MapLandmark[]) => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: '',
    affine: [1, 0, 0, 1, 0, 0] satisfies MapLayer['affine'],
    headingOffsetDeg: 0,
    headingSign: 1 as const,
    landmarks,
});

const TAKEN = { category: 'finds', collectedBy: { flag: 'got' } } as const;

export const builtSample = (): BuiltGame => ({
    icons: new Set(['logo', 'sword', 'map_tab', 'boat']),
    actors: new Set(['big_crab', 'imp', 'smith']),
    actorNotes: {
        big_crab: { name: 'Big Crab', picture: 'big_crab', hp: 40, filters: { kind: ['boss'] } },
        ghost_king: { name: 'Ghost King', filters: { kind: ['boss'] }, where: ['The Keep'] },
        imp: { name: 'Imp', picture: 'imp', hp: 4, drops: [{ item: 'Coin' }] },
        bat: { name: 'Bat', picture: 'smith' },
    },
    locations: {
        keep: {
            name: 'The Keep',
            map: {
                ...VIEW,
                layers: [
                    floor('keep', [
                        pin('b1', { label: 'Big Crab and friends', category: 'bosses' }),
                        pin('b2', { label: 'Ghost King', category: 'bosses' }),
                        pin('p1', { label: 'Smith', kind: 'npc' }),
                        pin('p2', { label: 'Old man', kind: 'npc' }),
                        pin('c1', { label: 'Chest', ...TAKEN }),
                        pin('c2', { label: 'Chest', ...TAKEN }),
                        pin('c3', { label: 'Coin Chest', ...TAKEN }),
                        pin('s1', { label: 'Sword', ...TAKEN }),
                        pin('d1', { label: 'Lever', category: 'levers' }),
                        pin('x1', { label: 'To the Cave', kind: 'exit', opensPlace: 'cave' }),
                        pin('x2', { label: 'A hole', kind: 'exit' }),
                        pin('x3', { label: 'Up the stairs', kind: 'exit', opensFloor: 'keep' }),
                        pin('g1', {
                            label: 'Go here',
                            kind: 'exit',
                            goal: { locationId: 'cave', pinId: 'x9' },
                        }),
                    ]),
                ],
            },
        },
        /* the same floor drawn for another place: its hole is the same pin */
        cave: {
            name: 'The Cave',
            map: { ...VIEW, layers: [floor('keep', [pin('x2', { kind: 'exit' })])] },
        },
    },
    sharedLayers: [],
    lists: new Map<string, unknown>([
        [
            'lists.json',
            {
                sets: {
                    coins: [
                        { id: 'k1', name: 'First', pinId: 's1' },
                        { id: 'k2', name: 'Last' },
                        /* says where it is in words, and opens nothing */
                        { id: 'k3', name: 'Shelf', where: 'On the top shelf' },
                    ],
                },
            },
        ],
    ]),
});

/* a step and a chapter not reached wait by themselves; one whose reveal holds on an empty save
 * is told at once */
const WALKTHROUGH: Catalogue['walkthrough'] = {
    chapters: [
        {
            id: 'one',
            title: 'First',
            steps: [
                { id: 'a', title: 'Wake', text: 'Do it.', done: { flag: 'a' } },
                { id: 'b', title: 'Walk', text: 'Do it.', done: { flag: 'b' } },
                {
                    id: 'c',
                    title: 'Open',
                    text: 'Do it.',
                    done: { flag: 'c' },
                    revealWhen: { not: { flag: 'x' } },
                },
            ],
        },
        {
            id: 'two',
            title: 'Second',
            steps: [
                {
                    id: 'd',
                    title: 'Late',
                    text: 'Do it.',
                    done: { flag: 'd' },
                    revealWhen: { flag: 'one' },
                },
                {
                    id: 'e',
                    title: 'Early',
                    text: 'Do it.',
                    done: { flag: 'e' },
                    revealWhen: { not: { flag: 'x' } },
                },
            ],
        },
    ],
};

export const builtCatalogue = (): Catalogue => ({
    ...SAMPLE_PACK.catalogue,
    items: [
        { id: 'sword', label: 'Sword', category: 'weapon', icon: 'sword' },
        { id: 'oar', label: 'Oar', category: 'tool', icon: 'oar' },
    ],
    pinCategories: [
        { id: 'bosses', label: 'Bosses', shownByDefault: true, doneWord: 'Beaten' },
        { id: 'finds', label: 'Finds', shownByDefault: true, doneWord: 'Collected' },
    ],
    pinRules: [{ id: 'sword', match: { label: 'Sword' }, icon: 'sword' }],
    actorNotes: {
        file: 'notes/foes.json',
        reference: {
            id: 'foes',
            title: 'Enemies',
            filters: [
                {
                    id: 'kind',
                    label: 'Kind',
                    choices: [
                        { id: 'boss', label: 'Bosses' },
                        { id: 'other', label: 'Others' },
                    ],
                },
            ],
        },
    },
    collectibles: [
        {
            id: 'coins',
            title: 'Coins',
            noun: 'coin',
            localSource: { file: 'notes/lists.json', key: 'sets.coins' },
        },
    ],
    walkthrough: WALKTHROUGH,
    missions: [
        { id: 'm1', title: 'Story', group: 'main', done: { flag: 'done' }, steps: [] },
        {
            id: 's1',
            title: 'Fetch the oar',
            group: 'side',
            done: { flag: 'a' },
            steps: [],
            reward: 'An oar',
        },
        { id: 's2', title: 'Feed the cat', group: 'side', done: { flag: 'b' }, steps: [] },
    ],
});
