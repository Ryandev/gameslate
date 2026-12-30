import type { SessionEvent } from '@mabelguide/sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { playerPlaceOf } from '../spoilers/spoiler-scope.js';
import {
    MAX_VISITED_AREAS,
    addVisited,
    useVisitedAreas,
    visitedKeyForGame,
} from './useVisitedAreas.js';

/* one list for every render, as the app's are: only the place may make the hook re-run */
const NO_EVENTS: SessionEvent[] = [];

/* the player's place in a state played */
const at = (locationId: string) => playerPlaceOf({ locationId }, true);

const entered = (key: string, gameId = 'g'): SessionEvent => ({
    id: key,
    timestamp: 0,
    gameId,
    kind: 'stage_entered',
    key,
});

describe('SPOILERS-12: the areas this device has seen the player in', () => {
    it("adds the player's place and the game's entered events, once each", () => {
        const events = [
            entered('cave'),
            entered('cave'),
            entered('elsewhere', 'other'),
            { ...entered('x'), kind: 'item_gained' as const },
        ];
        expect(addVisited(['town'], at('temple'), events, 'g')).toEqual(['town', 'temple', 'cave']);
    });

    it('returns the same list when nothing is new, so nothing is saved again', () => {
        const visited = ['town', 'cave'];
        expect(addVisited(visited, at('town'), [entered('cave')], 'g')).toBe(visited);
    });

    it('keeps at most MAX_VISITED_AREAS, forgetting the oldest, so a plugin cannot fill storage', () => {
        const full = Array.from({ length: MAX_VISITED_AREAS }, (_, i) => `area-${i}`);
        const next = addVisited(full, at('new-place'), [entered('newer')], 'g');
        expect(next).toHaveLength(MAX_VISITED_AREAS);
        expect(next.slice(-2)).toEqual(['new-place', 'newer']);
        expect(next).not.toContain('area-0');
        expect(next).not.toContain('area-1');
        expect(next).toContain('area-2');
    });
});

describe('SPOILERS-12: the visited areas, per game on this device', () => {
    beforeEach(() => localStorage.clear());

    it("loads each game's own areas, and saves a new place under the game it's in", () => {
        localStorage.setItem(visitedKeyForGame('g'), JSON.stringify(['town']));
        let game = 'g';
        let place: string | undefined = undefined;
        const hook = renderHook(() => useVisitedAreas(game, place, []));
        expect([...hook.result.current]).toEqual(['town']);
        game = 'h';
        hook.rerender();
        expect([...hook.result.current]).toEqual([]);
        place = at('cave');
        hook.rerender();
        expect([...hook.result.current]).toEqual(['cave']);
        expect(JSON.parse(localStorage.getItem(visitedKeyForGame('h')) ?? '[]')).toEqual(['cave']);
        expect(JSON.parse(localStorage.getItem(visitedKeyForGame('g')) ?? '[]')).toEqual(['town']);
        game = 'g';
        place = undefined;
        hook.rerender();
        expect([...hook.result.current]).toEqual(['town']);
        hook.unmount();
    });
});

describe("SPOILERS-30: a place seen only before play isn't visited", () => {
    beforeEach(() => localStorage.clear());

    /* an attract demo's level, or a boot screen's place: before the run reached play */
    const beforePlay = (locationId: string) => playerPlaceOf({ locationId }, false);

    it("an attract demo's level is not added, and the entered events still are", () => {
        const visited = ['town'];
        expect(addVisited(visited, beforePlay('e1m1'), [], 'g')).toBe(visited);
        expect(addVisited(visited, beforePlay('e1m1'), [entered('cave')], 'g')).toEqual([
            'town',
            'cave',
        ]);
    });

    it('the demo level is not saved; played there, it is', () => {
        let place = beforePlay('e1m1');
        const hook = renderHook(() => useVisitedAreas('g', place, NO_EVENTS));
        expect([...hook.result.current]).toEqual([]);
        expect(JSON.parse(localStorage.getItem(visitedKeyForGame('g')) ?? '[]')).toEqual([]);
        place = at('e1m1');
        hook.rerender();
        expect([...hook.result.current]).toEqual(['e1m1']);
        expect(JSON.parse(localStorage.getItem(visitedKeyForGame('g')) ?? '[]')).toEqual(['e1m1']);
        hook.unmount();
    });
});
