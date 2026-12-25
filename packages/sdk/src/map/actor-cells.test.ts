import debug from 'debug';
import { describe, expect, it } from 'vitest';
import { actorsInDrawnCells, stateWithDrawnActors } from './actor-cells.js';
import { EnemyActorSchema, type EnemyActor, type GameState } from '../types.js';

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

const actor = (id: string, extra: Partial<EnemyActor> = {}): EnemyActor => ({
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

describe('MAP-151: a cell no layer names stays hidden at "Only what I\'ve found"', () => {
    const typo = actor('typo', { cell: 'boss_room' });
    it('leaves it out unless hurt, and not while no layer hides cells', () => {
        expect(actorsInDrawnCells([typo], [layer], base, 'found')).toEqual([]);
        const hurt = actor('hurt', { cell: 'boss_room', health: { left: 1, full: 9 } });
        expect(actorsInDrawnCells([hurt], [layer], base, 'found')).toEqual([hurt]);
        expect(actorsInDrawnCells([typo], [{}], base, 'found')).toEqual([typo]);
        expect(actorsInDrawnCells([typo], [layer], base, 'left')).toEqual([typo]);
    });
});

describe('MAP-153: a cell no layer names is said once on the PC', () => {
    it('logs it once under gameslate:map, and leaves the actor out', () => {
        const lines: string[] = [];
        const before = debug.log;
        debug.log = (...args: unknown[]) => void lines.push(args.join(' '));
        debug.enable('gameslate:map');
        try {
            const a = [actor('x', { cell: 'dungeon-9' })];
            expect(actorsInDrawnCells(a, [layer], base, 'found')).toEqual([]);
            actorsInDrawnCells(a, [layer], base, 'found');
            expect(lines.filter(l => l.includes('dungeon-9'))).toHaveLength(1);
            /* a layer that hides no cells has no cell to name: nothing to say */
            actorsInDrawnCells([actor('y', { cell: 'quiet-1' })], [{}], base, 'found');
            expect(lines.some(l => l.includes('quiet-1'))).toBe(false);
        } finally {
            debug.disable();
            debug.log = before;
        }
    });
});
