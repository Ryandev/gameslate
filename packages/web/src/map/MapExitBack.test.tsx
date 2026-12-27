import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import type { CameFrom } from './exitTap.js';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { act } from 'react';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-553 to MAP-557 (#832): an exit that leads back the way the player came opens the place just
 * left, lights on arrival, and is only a card where nothing was tapped to get there. */

const here = state({ position: null, locationId: 'meadow' });
const exit = (id: string, over: Record<string, unknown> = {}) =>
    pin(id, { kind: 'exit', label: id, world: [30, 0, 30], ...over } as never);
const BACK_LABEL = 'Exit (back the way you came)';
const back = (id: string) => exit(id, { backTo: 'came-from', label: BACK_LABEL });

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

/** The shop's map, shown as a visited place, `cameFrom` where the player tapped in from. */
function shop(pins: MapLandmark[], cameFrom?: CameFrom) {
    const opened: Array<[string, unknown]> = [];
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    locationId: 'shop',
                    gameState: here,
                    mapConfig: oneLayerMap(pins),
                    mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
                    ...(cameFrom
                        ? { viewing: { hereName: 'Meadow', onFollow: () => undefined, cameFrom } }
                        : {}),
                    openPlace: { hasMap: () => true, open: (id, from) => opened.push([id, from]) },
                })}
            />,
            scopeAt('all', { state: here, visited: [], here: 'meadow' }),
        ),
    );
    const button = (label: string) =>
        [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(b =>
            b.textContent?.includes(label),
        );
    const lit = () =>
        [...r.container.querySelectorAll<HTMLElement>('.map-landmark.is-lit-exit')].map(
            b => b.textContent,
        );
    return { r, opened, button, lit, card: () => r.container.querySelector('.spot-body') !== null };
}

describe('MAP-553: a back exit opens the place just left', () => {
    it('goes to the place the player came from, with no card, from the place it stood in', () => {
        const s = shop([back('out')], { placeId: 'meadow' });
        s.r.click(s.button('Exit'));
        expect(s.opened).toEqual([['meadow', { placeId: 'shop' }]]);
        expect(s.card()).toBe(false);
    });

    it('leads each time to its own place: entered from A it goes to A, from C to C', () => {
        const a = shop([back('out')], { placeId: 'town' });
        a.r.click(a.button('Exit'));
        expect(a.opened.map(o => o[0])).toEqual(['town']);
        const c = shop([back('out')], { placeId: 'market' });
        c.r.click(c.button('Exit'));
        expect(c.opened.map(o => o[0])).toEqual(['market']);
    });
});

describe('MAP-554: it lights on arrival', () => {
    it('is lit for a moment, then not', () => {
        const s = shop([back('out'), exit('other', { opensPlace: 'sea' })], { placeId: 'meadow' });
        expect(s.lit()).toEqual([BACK_LABEL]);
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS + 10);
        });
        expect(s.lit()).toEqual([]);
    });
});

describe('MAP-555: reached any other way, it opens its card', () => {
    it('does not guess where the player came from', () => {
        const s = shop([back('out')]);
        s.r.click(s.button('Exit'));
        expect(s.opened).toEqual([]);
        expect(s.card()).toBe(true);
        expect(s.lit()).toEqual([]);
    });
});

describe('MAP-556: an exit that names no place for another reason is untouched', () => {
    it('keeps its card, though reached by a tap, and the label is never read', () => {
        const s = shop(
            [exit('hole', { label: BACK_LABEL }), exit('turn', { label: 'Turns you back' })],
            { placeId: 'meadow' },
        );
        s.r.click(s.button('Turns you back'));
        expect(s.opened).toEqual([]);
        expect(s.card()).toBe(true);
        expect(s.lit()).toEqual([]);
    });

    it('is not lit when the pin is not an exit', () => {
        const s = shop([pin('sign', { backTo: 'came-from', label: 'sign' } as never)], {
            placeId: 'meadow',
        });
        expect(s.lit()).toEqual([]);
    });
});
