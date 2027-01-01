import { describe, expect, it, vi } from 'vitest';
import { openPlaceOf } from './openPlace.js';

/* MAP-499 (#794): which places "Open map" is offered for, and what opening one does. */

function model(here: string) {
    const setViewedArea = vi.fn();
    const showSpotlight = vi.fn();
    const memo = {
        now: { current: false },
        press: { current: null },
        game: { current: null },
        resume: { current: false },
        layer: { current: 'x' },
    };
    const m = {
        gameId: 'g',
        gameState: { locationId: here },
        manifest: { locations: { temple: { name: 'T', map: {} }, bare: { name: 'B' } } },
        shell: { setViewedArea, followMemo: memo },
        live: { showSpotlight },
    } as never;
    return { open: openPlaceOf(m), setViewedArea, showSpotlight, memo };
}

describe('MAP-499: openPlaceOf', () => {
    it("offers a place that has a map, the player's own too, and none that has no map", () => {
        const { open } = model('temple');
        expect(open.hasMap('temple')).toBe(true);
        expect(open.hasMap('bare')).toBe(false);
        expect(open.hasMap('nowhere')).toBe(false);
    });

    it('opens another place as a visited place, remembering whether Follow was on', () => {
        const { open, setViewedArea, memo } = model('meadow');
        memo.now.current = true;
        open.open('temple');
        expect(setViewedArea).toHaveBeenCalledWith({
            gameId: 'g',
            locationId: 'temple',
            wasFollowing: true,
        });
    });

    it("opens the player's own place as their own floor, with Follow on again", () => {
        const { open, setViewedArea, showSpotlight, memo } = model('temple');
        open.open('temple');
        expect(setViewedArea).toHaveBeenCalledWith(null);
        expect(showSpotlight).toHaveBeenCalledWith(null);
        expect(memo.resume.current).toBe(true);
        expect(memo.layer.current).toBeNull();
    });
});
