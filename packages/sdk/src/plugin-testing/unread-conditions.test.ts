import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition } from '../condition.js';
import { revealOnly } from '../ref-gates.js';
import type { GameState } from '../types-schema.js';
import { unreadConditions } from './unread-conditions.js';

const SDK = path.resolve(import.meta.dirname, '../..');

/** A pack whose one Ref row is done when `done` holds. */
function pack(done: Condition, more: Partial<Catalogue> = {}): Catalogue {
    return {
        items: [{ id: 'lamp', label: 'Lamp' }],
        counters: [],
        missions: [],
        pinRules: [],
        collectibles: [],
        chips: [],
        inventoryLayouts: [],
        flagSets: [],
        reference: [{ id: 'jobs', title: 'Jobs', entries: [{ id: 'dancer', title: 'D', done }] }],
        ...more,
    };
}
const STATE: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'town',
    position: null,
    inventory: [],
    objectives: {},
    flags: { met: false },
    counters: { days: 0 },
    flagSets: { rooms: [0, 0] },
};
const BY = ': reference jobs/dancer.done';

describe('TEMPLATE-24: what a pack asks that its reader doesn’t say', () => {
    it.each<[string, Condition]>([
        ['a flag sent as false', { flag: 'met' }],
        ['a counter at nought', { counter: 'days', gte: 3 }],
        ['a byte in the set', { bit: { set: 'rooms', index: 1, mask: 4 } }],
        ['an item not held', { not: { has: 'lamp' } }],
        ['another place', { at: 'cave' }],
        ['what only Reveal opens', revealOnly('the ending')],
    ])('says nothing of %s', (_, done) => {
        expect(unreadConditions(pack(done), STATE)).toEqual([]);
    });

    it.each<[string, Condition, string]>([
        ['a flag', { flag: 'job_18' }, 'flag "job_18" is not in the state'],
        ['one under a not', { not: { flag: 'job_18' } }, 'flag "job_18" is not in the state'],
        [
            /* false beside it: the whole reads unknown, and Next passes the step over */
            'one beside a false one',
            { any: [{ flag: 'met' }, { flag: 'job_18' }] },
            'flag "job_18" is not in the state',
        ],
        [
            /* false beside it: the whole reads no today, and unknown once the first holds */
            'one a false one hides',
            { all: [{ flag: 'met' }, { flag: 'job_18' }] },
            'flag "job_18" is not in the state',
        ],
        ['a counter', { counter: 'stages', gte: 1 }, 'counter "stages" is not in the state'],
        [
            'a set',
            { byte: { set: 'chests', index: 0, eq: 1 } },
            'flag set "chests" is not in the state',
        ],
        [
            'a byte past the end of its set',
            { bit: { set: 'rooms', index: 2, mask: 1 } },
            'flag set "rooms" has 2 bytes, so byte 2 is not in the state',
        ],
        ['a story', { variant: 'second' }, 'the variant is not in the state'],
        ['a difficulty', { difficulty: 'hard' }, 'the difficulty is not in the state'],
    ])('names %s, and who asks', (_, done, says) => {
        expect(unreadConditions(pack(done), STATE)).toEqual([`${says}${BY}`]);
    });

    it('names the inventory once when none is read, and no item the reader calls unread', () => {
        const { inventory: _none, ...bare } = STATE;
        expect(unreadConditions(pack({ has: 'lamp' }), bare)).toEqual([
            `the inventory is not in the state${BY}`,
        ]);
        const said: GameState = { ...STATE, inventoryUnread: ['lamp'] };
        expect(unreadConditions(pack({ has: 'lamp' }), said)).toEqual([]);
    });

    it('asks what a named condition stands for, and says how many more ask the same', () => {
        const chips = [{ id: 'c', label: 'C', prompt: 'C?', when: { flag: 'job_18' } }];
        const conditions = { danced: { flag: 'job_18' } };
        const cat = pack({ ref: 'danced' }, { chips, conditions });
        expect(unreadConditions(cat, STATE)).toEqual([
            `flag "job_18" is not in the state${BY} and 2 more`,
        ]);
    });

    it('asks a place, its floors, their cells and their pins too', () => {
        const places = {
            town: {
                name: 'Town',
                reachedWhen: { flag: 'came' },
                map: {
                    layers: [
                        {
                            exploredWhen: { 'cell-1': { bit: { set: 'fog', index: 0, mask: 1 } } },
                            landmarks: [{ id: 'part', hiddenWhen: { not: { flag: 'found' } } }],
                            things: [{ id: 'lever', kind: 'lever', when: { flag: 'built' } }],
                        },
                    ],
                },
            },
        };
        expect(unreadConditions(pack({ flag: 'met' }), STATE, { places })).toEqual([
            'flag "came" is not in the state: place town.reachedWhen',
            'flag set "fog" is not in the state: place town.map.layers.0.exploredWhen.cell-1',
            'flag "found" is not in the state: place town.map.layers.0.landmarks.0.hiddenWhen',
            'flag "built" is not in the state: place town.map.layers.0.things.0.when',
        ]);
    });

    it('asks each flag and item that completes an objective', () => {
        const { inventory: _none, ...bare } = STATE;
        const objectives = [
            { id: 'a', completedByFlags: ['met', 'won'] },
            { id: 'b', completedByItems: ['lamp'] },
        ];
        const places = { town: { objectives } };
        expect(unreadConditions(pack({ flag: 'met' }), bare, { places })).toEqual([
            'flag "won" is not in the state: place town.objectives.0.completedByFlags',
            'the inventory is not in the state: place town.objectives.1.completedByItems',
        ]);
    });

    it('asks the floors the places share', () => {
        const sharedLayers = [{ id: 'whole', revealWhen: { flag: 'map' }, landmarks: [] }];
        expect(unreadConditions(pack({ flag: 'met' }), STATE, { sharedLayers })).toEqual([
            'flag "map" is not in the state: sharedLayers.0.revealWhen',
        ]);
    });

    it('leaves out what the test says another moment sends, and nothing else', () => {
        const cat = pack({ any: [{ flag: 'job_18' }, { flag: 'job_19' }] });
        expect(unreadConditions(cat, STATE, { sentElsewhere: ['job_18'] })).toEqual([
            `flag "job_19" is not in the state${BY}`,
        ]);
    });

    it('is what the template asks of its reader, with the game’s own places', () => {
        const text = fs.readFileSync(path.join(SDK, 'template/plugin/live.test.ts'), 'utf8');
        expect(text).toContain(
            'unreadConditions(played.catalogue, state, { places, sharedLayers }',
        );
        expect(text).not.toContain('catalogueFlagRefs');
        /* the maps built on the player's PC ask the declared sets, and the template has none of them */
        expect(text).toContain('played.catalogue.flagSets.filter(s => !(s in flagSets))');
    });
});
