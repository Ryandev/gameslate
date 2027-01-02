import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark, SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { LONG_PRESS_MS, LONG_PRESS_SLOP_PX } from '../hooks/useMapGestures.js';
import type { MapPanelProps } from './map-types.js';
import { openPlaceOf } from './openPlace.js';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { openPlaceMap } from '../hooks/useViewedArea.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { act } from 'react';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-518, MAP-519, MAP-520 (#794, #801): tapping an exit opens the map it leads to, as a floor
 * sign goes to its floor, and the exit there that leads back lights for a moment. */

const here = state({ position: null, locationId: 'meadow', flags: { seen: false } });
const exit = (id: string, over: Partial<MapLandmark> = {}) =>
    pin(id, { kind: 'exit', label: id, world: [30, 0, 30], ...over } as never);

describe('MAP-518: tapping an exit opens the map it leads to', () => {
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
            /** the place the Map shows (default: the player's, meadow) and whether it is visited */
            shows?: string;
            visiting?: boolean;
            spotlight?: MapPanelProps['spotlight'];
        } = {},
    ) {
        const opened: Array<[string, unknown]> = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: over.shows ?? 'meadow',
                        gameState: here,
                        ...(over.spotlight ? { spotlight: over.spotlight } : {}),
                        ...(over.visiting
                            ? { viewing: { hereName: 'Meadow', onFollow: () => undefined } }
                            : {}),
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
        expect(r.opened).toEqual([['cave', { placeId: 'meadow' }]]);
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

    it('keeps its card for an exit that names the place the Map shows, on the own map', () => {
        const r = tap([exit('door', { area: 'meadow' })]);
        expect(r.opened).toEqual([]);
        expect(r.card).toBe(true);
    });

    it('keeps its card for an exit that names the place being visited, and opens nothing again', () => {
        const r = tap([exit('door', { area: 'cave' })], { shows: 'cave', visiting: true });
        expect(r.opened).toEqual([]);
        expect(r.card).toBe(true);
    });

    it('goes by area alone only where the place may be opened: at "found" a visited one', () => {
        const pinsOf = () => [exit('door', { area: 'cave' })];
        expect(tap(pinsOf(), { level: 'found', visited: ['cave'] }).opened).toHaveLength(1);
        const unreached = tap(pinsOf(), { level: 'left', label: '?' });
        expect(unreached.opened).toEqual([]);
        expect(unreached.card).toBe(false);
    });

    it('opens no map for an exit a route or nudge spotlit while the level holds it back', () => {
        const held = exit('door', { opensPlace: 'cave', revealWhen: { flag: 'seen' } });
        const r = tap([held], {
            level: 'left',
            label: '?',
            spotlight: { target: { landmarkId: 'door' }, seq: 1 },
        });
        expect(r.opened).toEqual([]);
    });

    const touch = (type: string, fingers: Array<[number, number]> = []) =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
            touches: fingers.map(([clientX, clientY]) => ({ clientX, clientY })),
            changedTouches: [],
        });

    /* an exit that opens the cave, drawn: the pin's button, and what the Map opened */
    function mounted() {
        const opened: string[] = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'meadow',
                        gameState: here,
                        mapConfig: oneLayerMap([exit('door', { opensPlace: 'cave' })]),
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: () => true, open: id => opened.push(id) },
                    })}
                />,
                scopeAt('all', { state: here, here: 'meadow' }),
            ),
        );
        const pin = () => r.container.querySelector<HTMLElement>('button.map-landmark');
        return { r, opened, pin };
    }

    it('opens the card of an exit that opens a place on a right click, and not its map', () => {
        const { r, opened, pin } = mounted();
        act(() => {
            pin()?.dispatchEvent(
                new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
            );
        });
        expect(opened).toEqual([]);
        expect(r.text()).toContain('Open map');
    });

    it('opens the card of such an exit on a long press, and the tap after it does nothing', () => {
        vi.useFakeTimers();
        try {
            const { r, opened, pin } = mounted();
            act(() => {
                pin()?.dispatchEvent(touch('touchstart'));
            });
            act(() => {
                vi.advanceTimersByTime(500);
            });
            expect(r.text()).toContain('Open map');
            act(() => pin()?.click());
            expect(opened).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });

    /* a finger down at (100, 100), then the moves given, then the hold's time */
    function heldWith(...moves: Array<Array<[number, number]>>) {
        const m = mounted();
        act(() => {
            m.pin()?.dispatchEvent(touch('touchstart', [[100, 100]]));
        });
        for (const fingers of moves)
            act(() => {
                m.pin()?.dispatchEvent(touch('touchmove', fingers));
            });
        act(() => {
            vi.advanceTimersByTime(LONG_PRESS_MS + 20);
        });
        return m;
    }

    it("lets a finger held still wander the Map's own slop and still opens the card", () => {
        vi.useFakeTimers();
        try {
            const { r } = heldWith([[100 + LONG_PRESS_SLOP_PX - 5, 100]]);
            expect(r.text()).toContain('Open map');
        } finally {
            vi.useRealTimers();
        }
    });

    it('a finger that wanders past it is a drag: no card, and the tap after it is not swallowed', () => {
        vi.useFakeTimers();
        try {
            const { r, opened, pin } = heldWith([[100 + LONG_PRESS_SLOP_PX + 12, 100]]);
            expect(r.text()).not.toContain('Open map');
            act(() => pin()?.click());
            expect(opened).toEqual(['cave']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a second finger ends the hold', () => {
        vi.useFakeTimers();
        try {
            const { r } = heldWith([
                [100, 100],
                [140, 100],
            ]);
            expect(r.text()).not.toContain('Open map');
        } finally {
            vi.useRealTimers();
        }
    });

    it('a short touch is a tap: the map opens, no card', () => {
        vi.useFakeTimers();
        try {
            const { r, opened, pin } = mounted();
            act(() => {
                pin()?.dispatchEvent(touch('touchstart'));
                pin()?.dispatchEvent(touch('touchend'));
            });
            act(() => {
                vi.advanceTimersByTime(500);
            });
            act(() => pin()?.click());
            expect(opened).toEqual(['cave']);
            expect(r.text()).not.toContain('Open map');
        } finally {
            vi.useRealTimers();
        }
    });

    it('leaves a pin that is not an exit to its card, with the Open map button', () => {
        const r = tap([pin('door', { opensPlace: 'cave', kind: 'entry' } as never)]);
        expect(r.opened).toEqual([]);
        expect(r.text).toContain('Open map');
    });
});

describe('MAP-519: the exit back lights for a moment', () => {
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

    const CAME_FROM = { placeId: 'meadow' };
    const ui = (pins: MapLandmark[], cameFrom = CAME_FROM) =>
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
                        cameFrom,
                    },
                })}
            />,
            scopeAt('left', { state: here }),
        );

    const lit = (pins: MapLandmark[]) => {
        const r = render(ui(pins));
        const marked = () =>
            [...r.container.querySelectorAll<HTMLElement>('.map-landmark.is-lit-exit')].map(
                b => b.textContent,
            );
        return { marked, r, again: (next: MapLandmark[]) => r.rerender(ui(next)) };
    };

    it('is every exit that leads to the place just left, wherever it stands: origins differ', () => {
        const { marked } = lit([
            exit('far_back', { opensPlace: 'meadow', world: [90, 0, 90] }),
            exit('near_back', { area: 'meadow', world: [12, 0, 12] }),
            exit('elsewhere', { opensPlace: 'sea', world: [10, 0, 10] }),
        ]);
        expect(marked().sort()).toEqual(['far_back', 'near_back']);
    });

    it('lights the ones that are drawn, not one the level holds back', () => {
        const { marked } = lit([
            exit('hidden_back', {
                opensPlace: 'meadow',
                world: [11, 0, 11],
                revealWhen: { flag: 'seen' },
            }),
            exit('drawn_back', { opensPlace: 'meadow', world: [90, 0, 90] }),
        ]);
        expect(marked()).toEqual(['drawn_back']);
    });

    it('lights a back exit that is first drawn after the tap, once', () => {
        const { marked, again } = lit([exit('only', { opensPlace: 'sea' })]);
        expect(marked()).toEqual([]);
        again([exit('only', { opensPlace: 'sea' }), exit('late', { opensPlace: 'meadow' })]);
        expect(marked().join()).toContain('late');
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS + 10);
        });
        expect(marked()).toEqual([]);
        again([exit('only', { opensPlace: 'sea' }), exit('late', { opensPlace: 'meadow' })]);
        expect(marked()).toEqual([]);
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

describe('MAP-520: the way back to following is the one a place opened from Missions has', () => {
    it('keeps the follow the first place was opened with when an exit opens another', () => {
        const seen: unknown[] = [];
        const deps = {
            gameId: 'g',
            setViewedArea: (a: unknown) => seen.push(a),
            showSpotlight: () => undefined,
            followNow: { current: false },
        };
        openPlaceMap({ ...deps, wasFollowing: true }, 'cave', { cameFrom: { placeId: 'a' } });
        expect(seen[0]).toMatchObject({ locationId: 'cave', wasFollowing: true });
        openPlaceMap(deps, 'cave');
        expect(seen[1]).toMatchObject({ wasFollowing: false });
    });

    function wired(viewedArea: unknown, followNow = false) {
        const setViewedArea = vi.fn();
        const m = {
            gameId: 'g',
            gameState: { locationId: 'meadow' },
            manifest: { locations: { cave: { name: 'Cave', map: {} } } },
            shell: { setViewedArea, viewedArea, followMemo: { now: { current: followNow } } },
            live: { showSpotlight: vi.fn() },
        } as never;
        return { open: openPlaceOf(m).open, setViewedArea };
    }
    const from = { placeId: 'meadow' };

    it('openPlaceOf: the place shown already keeps the follow it was opened with, and the exit it came by', () => {
        const w = wired({ gameId: 'g', locationId: 'other', wasFollowing: true });
        w.open('cave', from);
        expect(w.setViewedArea).toHaveBeenCalledWith({
            gameId: 'g',
            locationId: 'cave',
            wasFollowing: true,
            cameFrom: from,
            /* the visit began there: the way to it stays (MAP-660) */
            askedFor: 'other',
        });
    });

    it("openPlaceOf: a place shown for another game is not the way back's: Follow as it is now", () => {
        const w = wired({ gameId: 'h', locationId: 'other', wasFollowing: true }, false);
        w.open('cave', from);
        expect(w.setViewedArea).toHaveBeenCalledWith(
            expect.objectContaining({ wasFollowing: false }),
        );
    });
});
