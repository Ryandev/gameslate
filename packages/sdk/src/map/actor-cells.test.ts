import { describe, expect, it } from 'vitest';
import { actorsInDrawnCells, stateWithDrawnActors, unnamedActorCells } from './actor-cells.js';
import { type PlacedActor } from '../types.js';
import { EnemyActorSchema, type EnemyActor, type GameState } from '../types-schema.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'castle',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    flagSets: { castleMap: [0b01, 0] },
};

/* hall is explored in `base`, tower is not */
const layer = {
    exploredWhen: {
        hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
        tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
    },
};

const actor = (id: string, extra: Partial<PlacedActor> = {}): PlacedActor => ({
    id,
    label: id,
    x: 0,
    y: 0,
    z: 0,
    ...extra,
});

const ids = (list: readonly EnemyActor[]) => list.map(a => a.id);

describe('MAP-150: a live actor names its cell', () => {
    it('takes a cell id and reads an actor with none as before', () => {
        expect(EnemyActorSchema.parse({ ...actor('a'), cell: 'tower' }).cell).toBe('tower');
        expect(EnemyActorSchema.parse(actor('a'))).toEqual(actor('a'));
    });

    it('refuses a value that is not a cell id', () => {
        expect(EnemyActorSchema.safeParse({ ...actor('a'), cell: 'not a cell!' }).success).toBe(
            false,
        );
    });
});

describe('MAP-151: an actor in a cell the level hides is left out', () => {
    const actors = [
        actor('hall-guard', { cell: 'hall' }),
        actor('tower-guard', { cell: 'tower' }),
        actor('nowhere', { cell: 'cellar' }),
        actor('uncelled'),
    ];

    it('leaves out the unexplored cell\'s actor at "Only what I\'ve found"', () => {
        expect(ids(actorsInDrawnCells(actors, [layer], base, 'found'))).toEqual([
            'hall-guard',
            'nowhere',
            'uncelled',
        ]);
    });

    it.each(['left', 'all'] as const)('changes nothing at level %s', level => {
        expect(actorsInDrawnCells(actors, [layer], base, level)).toEqual(actors);
    });

    it('draws it while the cell is not read (unknown is not "not explored")', () => {
        const unread = { ...base, flagSets: {} };
        expect(ids(actorsInDrawnCells(actors, [layer], unread, 'found'))).toContain('tower-guard');
        expect(ids(actorsInDrawnCells(actors, [layer], null, 'found'))).toContain('tower-guard');
    });

    it('draws an actor a layer that does not hide that cell can show', () => {
        const other = { exploredWhen: { hall: layer.exploredWhen.hall } };
        const both = actorsInDrawnCells(
            [actor('t', { cell: 'tower' })],
            [layer, other],
            base,
            'found',
        );
        expect(both).toEqual([]);
        const hallOnly = [layer, { exploredWhen: { tower: layer.exploredWhen.hall } }];
        expect(
            ids(actorsInDrawnCells([actor('t', { cell: 'tower' })], hallOnly, base, 'found')),
        ).toEqual(['t']);
    });

    it('draws an enemy the player has hurt, and one at full health is still left out', () => {
        const hurt = actor('hurt', { cell: 'tower', health: { left: 5, full: 10 } });
        const whole = actor('whole', { cell: 'tower', health: { left: 10, full: 10 } });
        const noFull = actor('nofull', { cell: 'tower', health: { left: 5 } });
        expect(ids(actorsInDrawnCells([hurt, whole, noFull], [layer], base, 'found'))).toEqual([
            'hurt',
        ]);
    });
});

describe('MAP-152: what the chat is told leaves the same actors out', () => {
    it("takes them out of the state's enemies and npcs, and leaves a list not read unread", () => {
        const state: GameState = {
            ...base,
            enemies: [actor('e1', { cell: 'tower' }), actor('e2', { cell: 'hall' })],
            npcs: [actor('n1', { cell: 'tower' })],
        };
        const seen = stateWithDrawnActors(state, [layer], 'found');
        expect(ids(seen.enemies ?? [])).toEqual(['e2']);
        expect(seen.npcs).toEqual([]);
        const unreadLists = stateWithDrawnActors(base, [layer], 'found');
        expect('enemies' in unreadLists).toBe(false);
        expect('npcs' in unreadLists).toBe(false);
    });
});

describe("MAP-151: a cell no layer names is drawn, as a pin's is", () => {
    it('draws it at every level, with or without a layer that hides cells', () => {
        const typo = actor('typo', { cell: 'boss_room' });
        for (const level of ['found', 'left', 'all'] as const) {
            expect(actorsInDrawnCells([typo], [layer], base, level)).toEqual([typo]);
            expect(actorsInDrawnCells([typo], [{}], base, level)).toEqual([typo]);
        }
    });
});

describe('MAP-153: a cell no layer names is told to the caller, and drawn', () => {
    it('lists it, and draws the actor', () => {
        const a = [actor('x', { cell: 'dungeon-9' }), actor('y', { cell: 'hall' }), actor('n', {})];
        expect(actorsInDrawnCells(a, [layer], base, 'found')).toEqual(a);
        expect(unnamedActorCells(a, [layer])).toEqual(['dungeon-9']);
    });

    it('has nothing to say when no layer hides cells, since there is no cell to name', () => {
        expect(unnamedActorCells([actor('y', { cell: 'quiet-1' })], [{}])).toEqual([]);
    });
});

describe('MAP-220: an actor in a shut secret cell is left out too', () => {
    const secret = { secretWhen: { nook: { flag: 'wallBroken' } } };
    const shut = { ...base, flags: {} };
    const open = { ...base, flags: { wallBroken: true } };
    const actors = [actor('nook-guard', { cell: 'nook' }), actor('free', {})];

    it.each(['found', 'left'] as const)('leaves it out while shut, at level %s', level => {
        expect(ids(actorsInDrawnCells(actors, [secret], shut, level))).toEqual(['free']);
        expect(ids(actorsInDrawnCells(actors, [secret], null, level))).toEqual(['free']);
    });

    it('draws it once the cell is open, and at Everything', () => {
        expect(ids(actorsInDrawnCells(actors, [secret], open, 'found'))).toEqual([
            'nook-guard',
            'free',
        ]);
        expect(ids(actorsInDrawnCells(actors, [secret], shut, 'all'))).toEqual([
            'nook-guard',
            'free',
        ]);
    });

    it('still draws a hurt enemy there (MAP-151)', () => {
        const hurt = actor('hurt', { cell: 'nook', health: { left: 1, full: 5 } });
        expect(ids(actorsInDrawnCells([hurt], [secret], shut, 'left'))).toEqual(['hurt']);
    });

    it('names no secret cell as unnamed, and takes it out of what the chat is told', () => {
        expect(unnamedActorCells(actors, [secret])).toEqual([]);
        const seen = stateWithDrawnActors({ ...shut, enemies: actors }, [secret], 'found');
        expect(ids(seen.enemies ?? [])).toEqual(['free']);
    });
});
