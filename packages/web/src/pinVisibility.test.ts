import type { MapLandmark } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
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
    isSpotlighted: () => false,
    categoryShown: () => true,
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
});
