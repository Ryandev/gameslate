import type { GameManifest, GameState } from '@gameslate/sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import type { WaypointAction } from '../settings/appConfig.js';
import { oneLayerMap, packData, pin } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { renderHook } from '../testing/renderHook.js';
import { useMapAssistants, useSpoilerScope } from './useAppModel.js';
import { visitedKeyForGame } from './useVisitedAreas.js';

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
        const hook = renderHook(() => useSpoilerScope(prefs, live, undefined, manifest));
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
            useSpoilerScope(
                { ...prefs, mapOptions } as unknown as Args[0],
                playing,
                pack as unknown as Args[2],
                manifest,
            ),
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
    const assist = () => {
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
            pack,
            pinRules: [],
            nav: { enabledPanels: ['map'], activePanel: 'chat' },
            setActivePanel: noop,
            loc: {},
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
});
