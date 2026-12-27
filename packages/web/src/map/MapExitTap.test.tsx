import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark, SpoilerLevel } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { openPlaceMap } from '../hooks/useViewedArea.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { act } from 'react';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-512, MAP-513, MAP-514 (#794, #801): tapping an exit opens the map it leads to, as a floor
 * sign goes to its floor, and the exit there that leads back lights for a moment. */

const here = state({ position: null, locationId: 'meadow', flags: { seen: false } });
const exit = (id: string, over: Partial<MapLandmark> = {}) =>
    pin(id, { kind: 'exit', label: id, world: [30, 0, 30], ...over } as never);

describe('MAP-512: tapping an exit opens the map it leads to', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    function tap(
        pins: MapLandmark[],
        over: {
            level?: SpoilerLevel;
            visited?: string[];
            hasMap?: (id: string) => boolean;
            label?: string;
        } = {},
    ) {
        const opened: Array<[string, unknown]> = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'meadow',
                        gameState: here,
                        mapConfig: oneLayerMap(pins),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: {
                            hasMap: over.hasMap ?? (() => true),
                            open: (id, from) => opened.push([id, from]),
                        },
                    })}
                />,
                scopeAt(over.level ?? 'all', {
                    state: here,
                    visited: over.visited ?? [],
                    here: 'meadow',
                }),
            ),
        );
        const button = [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(
            b => b.textContent?.includes(over.label ?? 'door'),
        );
        r.click(button);
        const card = r.container.querySelector('.spot-body') !== null;
        return { opened, card, text: r.container.textContent ?? '' };
    }

    it('goes straight to the place named by opensPlace, from where the exit stood, with no card', () => {
        const r = tap([exit('door', { opensPlace: 'cave' })]);
        expect(r.opened).toEqual([['cave', { placeId: 'meadow', world: [30, 0, 30] }]]);
        expect(r.card).toBe(false);
    });

    it('goes to the place of its area where it names no opensPlace', () => {
        expect(tap([exit('door', { area: 'cave' })]).opened.map(o => o[0])).toEqual(['cave']);
    });

    it('opens its card where the place may not be opened yet, or has no map', () => {
        const unreached = tap([exit('door', { opensPlace: 'cave' })], { level: 'found' });
        expect(unreached.opened).toEqual([]);
        expect(unreached.card).toBe(true);
        expect(
            tap([exit('door', { opensPlace: 'cave' })], { level: 'found', visited: ['cave'] })
                .opened,
        ).toHaveLength(1);
        const noMap = tap([exit('door', { opensPlace: 'cave' })], { hasMap: () => false });
        expect(noMap.opened).toEqual([]);
        expect(noMap.card).toBe(true);
    });

    it('opens no map for an exit the level holds back as "?"', () => {
        const held = exit('door', { opensPlace: 'cave', revealWhen: { flag: 'seen' } });
        expect(tap([held], { level: 'left', visited: ['cave'], label: '?' }).opened).toEqual([]);
    });

    it('leaves a pin that is not an exit to its card, with the Open map button', () => {
        const r = tap([pin('door', { opensPlace: 'cave', kind: 'entry' } as never)]);
        expect(r.opened).toEqual([]);
        expect(r.text).toContain('Open map');
    });
});

describe('MAP-513: the exit back lights for a moment', () => {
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

    const lit = (pins: MapLandmark[], cameFrom = { placeId: 'meadow', world: [10, 0, 10] }) => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'cave',
                        gameState: state({ position: null, locationId: 'meadow' }),
                        mapConfig: oneLayerMap(pins),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        viewing: {
                            hereName: 'Meadow',
                            onFollow: () => undefined,
                            cameFrom: { ...cameFrom, world: [10, 0, 10] },
                        },
                    })}
                />,
                scopeAt('all', { state: here }),
            ),
        );
        const marked = () =>
            [...r.container.querySelectorAll<HTMLElement>('.map-landmark.is-lit-exit')].map(
                b => b.textContent,
            );
        return { marked, r };
    };

    it('is the nearest of several that lead to the place just left, and only that one', () => {
        const { marked } = lit([
            exit('far_back', { opensPlace: 'meadow', world: [90, 0, 90] }),
            exit('near_back', { area: 'meadow', world: [12, 0, 12] }),
            exit('elsewhere', { opensPlace: 'sea', world: [10, 0, 10] }),
        ]);
        expect(marked().join()).toContain('near_back');
        expect(marked()).toHaveLength(1);
    });

    it('is none where no exit leads back, and goes out after a moment', () => {
        expect(lit([exit('only', { opensPlace: 'sea' })]).marked()).toEqual([]);
        const { marked } = lit([exit('back', { opensPlace: 'meadow' })]);
        expect(marked()).toHaveLength(1);
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS + 10);
        });
        expect(marked()).toEqual([]);
    });
});

describe('MAP-514: the way back to following is the one a place opened from Missions has', () => {
    it('keeps the follow the first place was opened with when an exit opens another', () => {
        const seen: unknown[] = [];
        const deps = {
            gameId: 'g',
            setViewedArea: (a: unknown) => seen.push(a),
            showSpotlight: () => undefined,
            followNow: { current: false },
        };
        openPlaceMap({ ...deps, wasFollowing: true }, 'cave', { placeId: 'a', world: [0, 0, 0] });
        expect(seen[0]).toMatchObject({ locationId: 'cave', wasFollowing: true });
        openPlaceMap(deps, 'cave');
        expect(seen[1]).toMatchObject({ wasFollowing: false });
    });
});
