import type { SessionEvent } from '@gameslate/sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import {
    MAX_VISITED_AREAS,
    addVisited,
    useVisitedAreas,
    visitedKeyForGame,
} from './useVisitedAreas.js';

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
        expect(addVisited(['town'], 'temple', events, 'g')).toEqual(['town', 'temple', 'cave']);
    });

    it('returns the same list when nothing is new, so nothing is saved again', () => {
        const visited = ['town', 'cave'];
        expect(addVisited(visited, 'town', [entered('cave')], 'g')).toBe(visited);
    });

    it('keeps at most MAX_VISITED_AREAS, forgetting the oldest, so a plugin cannot fill storage', () => {
        const full = Array.from({ length: MAX_VISITED_AREAS }, (_, i) => `area-${i}`);
        const next = addVisited(full, 'new-place', [entered('newer')], 'g');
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
        place = 'cave';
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
