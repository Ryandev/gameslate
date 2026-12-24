import type { MapLandmark, SpoilerView } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { isPinVisible, type PinVisibilityContext } from './pinVisibility.js';

const lm = (over: Partial<MapLandmark>): MapLandmark => ({
    id: 'p1',
    label: 'Pin',
    world: [0, 0, 0],
    ...over,
});
const ctx = (over: Partial<PinVisibilityContext> = {}): PinVisibilityContext => ({
    gameState: null,
    manualDoneForGame: undefined,
    pinRules: [],
    mapOptions: {
        showUncollected: true,
        showSecrets: true,
        showNpcs: true,
        showEnemies: true,
        showEntryExits: true,
        hideCompleted: false,
        showWalkedTrail: true,
        groupPinsBelowZoom: 2,
    },
    liveNpcCoveredRooms: new Set(),
    liveCoveredRooms: new Set(),
    activeObjectiveIds: new Set(),
    difficultyUnknown: false,
    isSpotlighted: () => false,
    categoryShown: () => true,
    cellView: () => 'shown',
    pinCategories: [],
    ...over,
});
const opts = (over: Partial<PinVisibilityContext['mapOptions']>) => ({
    mapOptions: { ...ctx().mapOptions, ...over },
});

describe('isPinVisible', () => {
    it('never draws calibration points, even spotlighted', () => {
        expect(isPinVisible(lm({ id: 'ref_x' }), ctx({ isSpotlighted: () => true }))).toBe(false);
    });
    it('a spotlighted pin shows even when its kind is toggled off', () => {
        expect(
            isPinVisible(
                lm({ kind: 'enemy' }),
                ctx({ ...opts({ showEnemies: false }), isSpotlighted: () => true }),
            ),
        ).toBe(true);
    });
    it('a pin marked done hides only with "hide completed"', () => {
        const gameState = {
            phase: 'in_stage' as const,
            provenance: { source: 'ram' as const, asOf: 0 },
            locationId: 'town',
            position: null,
            inventory: [],
            objectives: {},
            flags: {},
        };
        const done = { gameState, manualDoneForGame: new Set(['town:p1']) };
        expect(isPinVisible(lm({}), ctx(done))).toBe(true);
        expect(isPinVisible(lm({}), ctx({ ...done, ...opts({ hideCompleted: true }) }))).toBe(
            false,
        );
    });
    it('MAP-64: "hide completed" keeps a done pin of a still-a-place category, not one done by hand', () => {
        const gameState = state({ locationId: 'town', flags: { opened: true } });
        const door = lm({ category: 'doors', collectedBy: { flag: 'opened' } });
        const hide = {
            gameState,
            pinCategories: [
                { id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true },
            ],
            ...opts({ hideCompleted: true }),
        };
        expect(isPinVisible(door, ctx({ ...hide, manualDoneForGame: new Set() }))).toBe(true);
        /* the player ticked it off by hand: it goes with the toggle, as any done pin does */
        expect(
            isPinVisible(
                lm({ category: 'doors' }),
                ctx({
                    ...hide,
                    gameState: state({ locationId: 'town' }),
                    manualDoneForGame: new Set(['town:p1']),
                }),
            ),
        ).toBe(false);
        /* a category without the flag is hidden as before */
        expect(
            isPinVisible(
                lm({ category: 'chests', collectedBy: { flag: 'opened' } }),
                ctx({ ...hide, manualDoneForGame: new Set() }),
            ),
        ).toBe(false);
    });
    it('MAP-05: an enemy the save says is beaten for good is not drawn; unknown is', () => {
        const gameState = {
            phase: 'in_stage' as const,
            provenance: { source: 'ram' as const, asOf: 0 },
            locationId: 'tower',
            position: null,
            inventory: [],
            objectives: {},
            flags: { knuckle_beaten: true },
        };
        const knuckle = lm({ kind: 'enemy', hiddenWhen: { flag: 'knuckle_beaten' } });
        expect(isPinVisible(knuckle, ctx({ gameState }))).toBe(false);
        expect(
            isPinVisible(
                knuckle,
                ctx({ gameState: { ...gameState, flags: { knuckle_beaten: false } } }),
            ),
        ).toBe(true);
        /* fail-loud: a flag the game doesn't report leaves the pin drawn */
        expect(isPinVisible(knuckle, ctx({ gameState: { ...gameState, flags: {} } }))).toBe(true);
    });
    it('static NPC/enemy pins give way to live actors streamed for their room', () => {
        expect(
            isPinVisible(
                lm({ kind: 'npc', id: 'act_r2_x' }),
                ctx({ liveNpcCoveredRooms: new Set([2]) }),
            ),
        ).toBe(false);
        expect(
            isPinVisible(
                lm({ kind: 'enemy', id: 'act_r2_x' }),
                ctx({ liveCoveredRooms: new Set([2]) }),
            ),
        ).toBe(false);
        expect(
            isPinVisible(
                lm({ kind: 'enemy', id: 'act_r3_x' }),
                ctx({ liveCoveredRooms: new Set([2]) }),
            ),
        ).toBe(true);
    });
    it('objective pins need their objective active', () => {
        const pin = lm({ requiresObjective: 'o1' });
        expect(isPinVisible(pin, ctx())).toBe(false);
        expect(isPinVisible(pin, ctx({ activeObjectiveIds: new Set(['o1']) }))).toBe(true);
    });
    describe('MAP-47: an objective pin while the difficulty is unknown', () => {
        const unknown = { difficultyUnknown: true };
        const state = (flags: Record<string, boolean>) => ({
            phase: 'in_stage' as const,
            provenance: { source: 'ram' as const, asOf: 0 },
            locationId: 'e1m1',
            position: null,
            inventory: [],
            objectives: {},
            flags,
        });
        const hard = lm({ requiresObjective: 'o1', hiddenWhen: { flag: 'skill_easy' } });
        it('follows its own hiddenWhen: shown unless it holds', () => {
            expect(isPinVisible(hard, ctx({ ...unknown, gameState: state({}) }))).toBe(true);
            expect(
                isPinVisible(hard, ctx({ ...unknown, gameState: state({ skill_easy: false }) })),
            ).toBe(true);
            expect(
                isPinVisible(hard, ctx({ ...unknown, gameState: state({ skill_easy: true }) })),
            ).toBe(false);
        });
        it('with no hiddenWhen it follows its objective as before', () => {
            expect(isPinVisible(lm({ requiresObjective: 'o1' }), ctx(unknown))).toBe(false);
        });
        it('with the difficulty known it follows its objective, hiddenWhen or not', () => {
            expect(isPinVisible(hard, ctx({ gameState: state({}) }))).toBe(false);
            expect(
                isPinVisible(
                    hard,
                    ctx({ gameState: state({}), activeObjectiveIds: new Set(['o1']) }),
                ),
            ).toBe(true);
        });
        it('still honours the pin kinds toggle', () => {
            expect(
                isPinVisible(
                    hard,
                    ctx({ ...unknown, gameState: state({}), ...opts({ showUncollected: false }) }),
                ),
            ).toBe(false);
        });
    });
    it.each([
        ['exit', { kind: 'exit' }, 'showEntryExits'],
        ['poi', {}, 'showSecrets'],
        ['npc', { kind: 'npc' }, 'showNpcs'],
    ] as const)('%s pins follow their toggle', (_name, over, toggle) => {
        expect(isPinVisible(lm(over), ctx(opts({ [toggle]: false })))).toBe(false);
    });
});

describe('pin categories', () => {
    it("hides a pin whose category the player turned off, unless it's spotlighted", () => {
        const bonus = lm({ category: 'bonuses' });
        const hideBonuses = { categoryShown: (c: string) => c !== 'bonuses' };
        expect(isPinVisible(bonus, ctx(hideBonuses))).toBe(false);
        expect(isPinVisible(lm({ category: 'ammo' }), ctx(hideBonuses))).toBe(true);
        expect(isPinVisible(bonus, ctx({ ...hideBonuses, isSpotlighted: () => true }))).toBe(true);
        expect(isPinVisible(lm({}), ctx({ categoryShown: () => false }))).toBe(true);
    });

    describe('a pin in a cell the map hides (MAP-99)', () => {
        const hides = (view: SpoilerView): Partial<PinVisibilityContext> => ({
            cellView: cell => (cell === 'room3' ? view : 'shown'),
        });
        const gameState = {
            phase: 'in_stage' as const,
            provenance: { source: 'ram' as const, asOf: 0 },
            locationId: 'forest',
            position: null,
            inventory: [],
            objectives: {},
            flags: {},
        };
        const enemy = lm({ kind: 'enemy', cell: 'room3' });
        it('MAP-99: is not drawn where the level leaves the cell out, of any kind', () => {
            expect(isPinVisible(enemy, ctx(hides('withheld')))).toBe(false);
            expect(isPinVisible(lm({ cell: 'room3' }), ctx(hides('withheld')))).toBe(false);
        });
        it('MAP-99: is drawn where the cell is fogged, drawn, or not its own, or names none', () => {
            expect(isPinVisible(enemy, ctx(hides('masked')))).toBe(true);
            expect(isPinVisible(enemy, ctx(hides('shown')))).toBe(true);
            expect(isPinVisible(lm({ kind: 'enemy', cell: 'room4' }), ctx(hides('withheld')))).toBe(
                true,
            );
            expect(isPinVisible(lm({ kind: 'enemy' }), ctx(hides('withheld')))).toBe(true);
        });
        it('MAP-99: is drawn when the player has found it or routed to it', () => {
            const found = { gameState, manualDoneForGame: new Set(['forest:p1']) };
            expect(
                isPinVisible(lm({ cell: 'room3' }), ctx({ ...found, ...hides('withheld') })),
            ).toBe(true);
            expect(
                isPinVisible(enemy, ctx({ ...hides('withheld'), isSpotlighted: () => true })),
            ).toBe(true);
        });
        it('MAP-62, MAP-99: an opened door in a cell left out stays out until the cell is entered', () => {
            /* the game ticked it, which finds a chest, but a door is a place, not a find */
            const doors = [
                { id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true },
            ];
            const ticked = { gameState: state({ flags: { opened: true } }), pinCategories: doors };
            const door = lm({ cell: 'room3', category: 'doors', collectedBy: { flag: 'opened' } });
            expect(isPinVisible(door, ctx({ ...ticked, ...hides('withheld') }))).toBe(false);
            expect(isPinVisible(door, ctx({ ...ticked, ...hides('shown') }))).toBe(true);
            /* a pin of another category, ticked, is found and is drawn */
            const chest = lm({ cell: 'room3', collectedBy: { flag: 'opened' } });
            expect(isPinVisible(chest, ctx({ ...ticked, ...hides('withheld') }))).toBe(true);
        });
    });
});
