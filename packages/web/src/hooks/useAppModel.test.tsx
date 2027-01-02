import type { GameManifest, GameState } from '@mabelguide/sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from '../ai/chat-chips.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import type { WaypointAction } from '../settings/appConfig.js';
import { oneLayerMap, packData, pin } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { renderHook } from '../testing/renderHook.js';
import { useMapAssistants, useSpoilerScope } from './useAppModel.js';
import { WAY_MANIFEST } from '../testing/wayMap.js';
import { visitedKeyForGame } from './useVisitedAreas.js';
import type { ViewedArea } from './useViewedArea.js';

/*
 * SPOILERS-30 through the app's wiring (#111): the place a state names counts as the player's,
 * and as visited, only once the PC says its run has reached play (`playerPlace`).
 */

type Args = Parameters<typeof useSpoilerScope>;
const prefs = {
    spoilers: { startLevel: 'left', games: {} },
    mapOptions: {},
    updateSpoilers: () => undefined,
} as unknown as Args[0];
const manifest = { locations: { castle: { name: 'Dracula Castle' } } } as unknown as GameManifest;
const state = { phase: 'loading', locationId: 'castle' } as unknown as GameState;
const liveAt = (playerPlace: string | undefined) =>
    ({ gameId: 'g', gameState: state, playerPlace, events: [] }) as unknown as Args[1];
const savedVisited = (): unknown =>
    JSON.parse(localStorage.getItem(visitedKeyForGame('g')) ?? '[]');

describe("SPOILERS-30: the app counts a place as the player's only once the run reaches play", () => {
    beforeEach(() => localStorage.clear());

    it('before play the place is neither the player’s nor visited; once played, it is both', () => {
        let live = liveAt(undefined);
        const hook = renderHook(() =>
            useSpoilerScope(prefs, live, {
                pack: undefined,
                manifest,
                shell: { viewedArea: null },
            }),
        );
        expect(hook.result.current.scope.here).toBeUndefined();
        expect(hook.result.current.scope.namesUnseen('Dracula Castle')).toBe(true);
        expect(savedVisited()).toEqual([]);
        live = liveAt('castle');
        hook.rerender();
        expect(hook.result.current.scope.here).toBe('castle');
        expect(hook.result.current.scope.namesUnseen('Dracula Castle')).toBe(false);
        expect(savedVisited()).toEqual(['castle']);
        hook.unmount();
    });
});

describe('MAP-440: the app hands every page what NEXT names for the goal pins', () => {
    beforeEach(() => localStorage.clear());
    const pack = packData({
        items: [{ id: 'tooth', label: 'Tooth' }],
        walkthrough: {
            chapters: [
                {
                    id: 'c',
                    title: 'Castle',
                    locationId: 'castle',
                    steps: [
                        {
                            id: 's',
                            title: 'Take it',
                            text: 'Go.',
                            done: { has: 'tooth' },
                            pinId: 'creature',
                        },
                    ],
                },
            ],
        },
    });
    const playing = {
        gameId: 'g',
        gameState: { ...state, phase: 'in_stage', inventory: [], flags: {} },
        playerPlace: 'castle',
        events: [],
    } as unknown as Args[1];
    const goalWith = (mapOptions: object) => {
        const hook = renderHook(() =>
            useSpoilerScope({ ...prefs, mapOptions } as unknown as Args[0], playing, {
                pack: pack as unknown as Args[2]['pack'],
                manifest,
                shell: { viewedArea: null },
            }),
        );
        const goal = hook.result.current.scope.nextGoal;
        hook.unmount();
        return goal;
    };

    it('is the goal of the step NEXT shows', () => {
        expect(goalWith({})).toEqual({ locationId: 'castle', pinId: 'creature' });
    });

    it('is null with the Map option "Next mark" off, so no goal pin is drawn for it', () => {
        expect(goalWith({ showNextMark: false })).toBeNull();
    });
});

describe('MAP-658, MAP-660: the app gives the Map the ways by exits to the place it shows', () => {
    beforeEach(() => localStorage.clear());
    const playing = {
        ...liveAt('field'),
        gameId: 'way',
        gameState: { ...state, phase: 'in_stage', locationId: 'field', inventory: [], flags: {} },
    } as unknown as Args[1];
    const asked = {
        ...prefs,
        spoilers: { startLevel: 'left', games: { way: { level: 'left', reveals: [] } } },
    } as unknown as Args[0];
    const scopeShowing = (viewedArea: ViewedArea | null) => {
        const hook = renderHook(() =>
            useSpoilerScope(asked, playing, {
                pack: packData() as unknown as Args[2]['pack'],
                manifest: WAY_MANIFEST,
                shell: { viewedArea },
            }),
        );
        const { wayBack, onTheWay } = hook.result.current.scope;
        hook.unmount();
        return { wayBack, onTheWay: [...(onTheWay ?? [])] };
    };
    const showing = (over: Partial<ViewedArea>): ViewedArea => ({
        gameId: 'way',
        locationId: 'ranch',
        wasFollowing: false,
        ...over,
    });

    it('to the place shown, and on to the one the visit began on', () => {
        expect(scopeShowing(showing({}))).toEqual({
            wayBack: ['field', 'road', 'ranch'],
            onTheWay: ['field', 'road', 'ranch'],
        });
        expect(scopeShowing(showing({ locationId: 'road', askedFor: 'ranch' }))).toEqual({
            wayBack: ['field', 'road'],
            onTheWay: ['field', 'road', 'ranch'],
        });
    });

    it("none on the player's own map, or for a place shown in another game", () => {
        const none = { wayBack: [], onTheWay: [] };
        expect(scopeShowing(null)).toEqual(none);
        expect(scopeShowing(showing({ locationId: 'field' }))).toEqual(none);
        expect(scopeShowing(showing({ gameId: 'other' }))).toEqual(none);
    });
});

describe('FIRSTRUN-23: an unasked game holds Chat and the AI to what the player has found', () => {
    const cave = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'Test',
        capabilities: [],
        items: {},
        locations: {
            cave: {
                name: 'Cave',
                objectives: [
                    { id: 'light', label: 'Light the Zorblax', completedByItems: ['lamp'] },
                ],
            },
        },
    } as unknown as GameManifest;
    const caveState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'cave',
        position: null,
        inventory: [],
        objectives: {},
        flags: {},
        counters: {},
    } as unknown as GameState;
    const live = {
        gameId: 'g',
        gameState: caveState,
        playerPlace: 'cave',
        events: [],
    } as unknown as Args[1];
    const prefsWith = (startLevel: string, games: object) =>
        ({
            spoilers: { startLevel, games },
            mapOptions: {},
            updateSpoilers: () => undefined,
        }) as unknown as Args[0];

    /* what the app hands Chat's chips and the AI's prompt, from the scope the hook makes */
    const toldFor = (startLevel: string, games: object) => {
        const hook = renderHook(() =>
            useSpoilerScope(prefsWith(startLevel, games), live, {
                pack: undefined,
                manifest: cave,
                shell: { viewedArea: null },
            }),
        );
        const { scope } = hook.result.current;
        hook.unmount();
        const chips = buildContextualChatPrompts({
            pack: packData({}),
            manifest: cave,
            state: caveState,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: scope,
        });
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: cave,
            hintGraph: null,
            state: caveState,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scope,
        });
        return JSON.stringify(chips) + prompt;
    };

    beforeEach(() => localStorage.clear());

    it.each(['found', 'left', 'everything'])(
        'names no open objective at a starting level of %s while the game is not asked about',
        startLevel => {
            expect(toldFor(startLevel, {})).not.toContain('Light the Zorblax');
        },
    );

    it('once the game is answered, the player’s level applies as before', () => {
        expect(toldFor('found', { g: { level: 'everything' } })).toContain('Light the Zorblax');
        expect(toldFor('everything', { g: { level: 'found' } })).not.toContain('Light the Zorblax');
    });
});

describe('SPOILERS-75: the app hands wayfinding the place of the pin NEXT names', () => {
    const pack = packData({
        items: [{ id: 'tooth', label: 'Tooth' }],
        walkthrough: {
            chapters: [
                {
                    id: 'c',
                    title: 'Cellar',
                    locationId: 'cellar',
                    steps: [
                        {
                            id: 's',
                            title: 'Open the sealed door',
                            text: 'Go.',
                            done: { has: 'tooth' },
                            pinId: 'ex_1',
                        },
                    ],
                },
            ],
        },
    });
    const here = { ...state, phase: 'in_stage', locationId: 'temple', inventory: [], flags: {} };
    const door = pin('ex_1', {
        label: 'Side Door',
        world: [4, 0, 4],
        revealWhen: { flag: 'seen' },
    });
    const toasts: string[] = [];
    const noop = () => undefined;
    const assist = (viewedArea: ViewedArea | null = null) => {
        toasts.length = 0;
        const gameState = here as unknown as GameState;
        const args = {
            spoilers: { scope: scopeAt('left', { state: gameState, catalogue: pack.catalogue }) },
            prefs: {},
            flashToast: (m: string) => toasts.push(m),
            live: {
                positionRef: { current: null },
                connectedClients: 2,
                send: noop,
                showSpotlight: noop,
                broadcastTrail: noop,
            },
            gameState,
            gameId: 'g',
            shell: { viewedArea },
            manifest: {
                locations: { temple: { name: 'Temple' }, cellar: { name: 'Cellar' } },
            },
            pack,
            pinRules: [],
            nav: { enabledPanels: ['map'], activePanel: 'chat' },
            setActivePanel: noop,
            loc: { locMeta: { name: 'Temple' } },
            locMap: oneLayerMap([door]),
            pins: { customPinsForLocation: [] },
            nudge: { closeNudgeCard: noop },
        } as unknown as Parameters<typeof useMapAssistants>[0];
        return renderHook(() => useMapAssistants(args));
    };

    it('a route to the pin of the same id in the player\'s place is "Wayfinding"', () => {
        const hook = assist();
        hook.result.current.way.plotRouteToLandmark(door);
        expect(toasts).toEqual(['Wayfinding']);
        hook.unmount();
    });

    it("a route to the pin in the place of Next's step says the title", () => {
        const hook = assist();
        const action = {
            kind: 'waypoint',
            id: 'w',
            label: 'Set waypoint',
            targetName: '?',
            landmarkId: 'ex_1',
            world: door.world,
        } as unknown as WaypointAction;
        hook.result.current.way.setWaypointFromAction(action, true, 'cellar');
        expect(toasts).toEqual(['Wayfind: Open the sealed door']);
        hook.unmount();
    });

    it.each([
        ['the place the Map shows', { gameId: 'g', locationId: 'cellar' }, 'Cellar'],
        ["the player's place, where it shows that", null, 'Temple'],
        [
            "the player's place, for a place shown in another game",
            { gameId: 'h', locationId: 'cellar' },
            'Temple',
        ],
    ])("MAP-661: a pin's card names %s", (_case, area, name) => {
        const hook = assist(area && { ...area, wasFollowing: false });
        const gate = pin('gate', { kind: 'exit', label: 'Gate' });
        expect(hook.result.current.spot.getSpotHint(gate)?.tier1).toBe(`Exit in ${name}.`);
        hook.unmount();
    });
});
