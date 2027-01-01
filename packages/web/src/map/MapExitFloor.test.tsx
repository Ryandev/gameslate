import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationMapConfig, MapLandmark, SpoilerLevel } from '@mabelguide/sdk';
import { act } from 'react';
import { MapPanel } from './MapPanel.js';
import { openPlaceOf } from './openPlace.js';
import { exitToOpen } from './exitTap.js';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-639 to MAP-641 (#1409): a way out that names a floor of its place shows that floor when tapped,
 * and the way back there lights for a moment. It makes no route. */

const here = state({ position: null, locationId: 'meadow', flags: {} });
const exit = (id: string, over: Partial<MapLandmark> = {}) =>
    pin(id, { kind: 'exit', label: id, world: [30, 0, 30], ...over } as never);

/* two floors of the meadow: f1 (the first, where the player is) and f2 */
function twoFloors(
    onF1: MapLandmark[],
    onF2: MapLandmark[],
    f2: { revealWhen?: { flag: string } } = {},
): LocationMapConfig {
    const one = oneLayerMap(onF1, 'f1');
    const two = oneLayerMap(onF2, 'f2');
    const [a] = one.layers;
    const [b] = two.layers;
    if (!a || !b) throw new Error('fixture has no floor');
    return { ...one, layers: [a, { ...b, priority: 1, ...f2 }] };
}

describe('MAP-639: a tap on a way out that names a floor shows that floor', () => {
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

    function mounted(
        map: LocationMapConfig,
        over: { level?: SpoilerLevel; shows?: string; arrivesOn?: string } = {},
    ) {
        const opened: string[] = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: over.shows ?? 'meadow',
                        ...(over.arrivesOn && {
                            viewing: {
                                hereName: 'Meadow',
                                onFollow: () => undefined,
                                layerId: over.arrivesOn,
                            },
                        }),
                        gameState: here,
                        mapConfig: map,
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: () => true, open: id => opened.push(id) },
                    })}
                />,
                scopeAt(over.level ?? 'all', { state: here, here: 'meadow' }),
            ),
        );
        const button = (label: string) =>
            [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(b =>
                b.textContent?.includes(label),
            );
        const shownFloor = () =>
            r.container.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
        const lit = () =>
            [...r.container.querySelectorAll<HTMLElement>('.map-landmark.is-lit-exit')].map(
                b => b.textContent,
            );
        return { r, opened, button, shownFloor, lit };
    }

    it('goes to that floor with no card, and opens no other place', () => {
        const m = mounted(twoFloors([exit('stairs', { opensFloor: 'f2' })], []));
        expect(m.shownFloor()).toBe('f1');
        act(() => m.button('stairs')?.click());
        expect(m.shownFloor()).toBe('f2');
        expect(m.r.container.querySelector('.spot-body')).toBeNull();
        expect(m.opened).toEqual([]);
    });

    it('opens the card on a right click, and stays on the floor', () => {
        const m = mounted(twoFloors([exit('stairs', { opensFloor: 'f2' })], []));
        act(() => {
            m.button('stairs')?.dispatchEvent(
                new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
            );
        });
        expect(m.shownFloor()).toBe('f1');
        expect(m.r.container.querySelector('.spot-body')).not.toBeNull();
    });

    it('keeps its card for the floor already shown, and for an opensPlace that is another place', () => {
        const same = mounted(twoFloors([exit('stairs', { opensFloor: 'f1' })], []));
        act(() => same.button('stairs')?.click());
        expect(same.shownFloor()).toBe('f1');
        expect(same.r.container.querySelector('.spot-body')).not.toBeNull();
    });

    it('a way out to a floor of another place opens that place, not a floor here', () => {
        const m = mounted(
            twoFloors([exit('stairs', { opensPlace: 'cave', opensFloor: 'f2' })], []),
        );
        act(() => m.button('stairs')?.click());
        expect(m.opened).toEqual(['cave']);
        expect(m.shownFloor()).toBe('f1');
    });

    it('keeps its card where the floor is held back at this level', () => {
        const m = mounted(
            twoFloors([exit('stairs', { opensFloor: 'f2' })], [], { revealWhen: { flag: 'open' } }),
            { level: 'left' },
        );
        const button = m.button('stairs');
        expect(button).toBeDefined();
        act(() => button?.click());
        expect(m.r.container.querySelector('.spot-body')).not.toBeNull();
        /* a held-back floor has no tab: none names it */
        expect(m.r.container.textContent).not.toContain('f2');
    });

    it('MAP-639: a place opened on a floor the level holds back opens on the floor it would choose', () => {
        const map = () =>
            twoFloors(
                [exit('on_f1', { world: [10, 0, 10] })],
                [exit('on_f2', { world: [20, 0, 20] })],
                {
                    revealWhen: { flag: 'open' },
                },
            );
        const left = mounted(map(), { level: 'left', arrivesOn: 'f2' });
        expect(left.button('on_f1')).toBeDefined();
        expect(left.button('on_f2')).toBeUndefined();
        const all = mounted(map(), { level: 'all', arrivesOn: 'f2' });
        expect(all.button('on_f2')).toBeDefined();
    });

    it('MAP-640: lights the ways out on the new floor that name the floor left, once, for a moment', () => {
        const m = mounted(
            twoFloors(
                [exit('stairs', { opensFloor: 'f2' })],
                [
                    exit('back', { opensFloor: 'f1', world: [60, 0, 60] }),
                    exit('elsewhere', { opensFloor: 'f3', world: [20, 0, 20] }),
                    exit('other_place', {
                        opensPlace: 'cave',
                        opensFloor: 'f1',
                        world: [70, 0, 70],
                    }),
                ],
            ),
        );
        expect(m.lit()).toEqual([]);
        act(() => m.button('stairs')?.click());
        expect(m.lit()).toEqual(['back']);
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS + 10);
        });
        expect(m.lit()).toEqual([]);
    });

    it('MAP-641: draws no floor tag for it, and nothing in the routing reads the field', () => {
        const m = mounted(twoFloors([exit('stairs', { opensFloor: 'f2' })], []));
        expect(m.r.container.querySelector('.map-floor-anchor')).toBeNull();
        const nav = `${process.cwd()}/packages/web/src/nav`;
        const reading = readdirSync(nav)
            .filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'))
            .filter(f => readFileSync(`${nav}/${f}`, 'utf8').includes('opensFloor'));
        expect(reading).toEqual([]);
    });
});

describe('MAP-639: the place a floor exit opens', () => {
    const gate = {
        here: 'meadow',
        shown: true,
        openable: () => true,
        hasMap: () => true,
    };
    it('names no place for a way out to a floor of this one, even with an area elsewhere', () => {
        expect(exitToOpen(exit('s', { opensFloor: 'f2', area: 'cave' }), gate)).toBeUndefined();
    });
    it('still opens the place of opensPlace', () => {
        expect(exitToOpen(exit('s', { opensPlace: 'cave', opensFloor: 'f2' }), gate)).toBe('cave');
    });

    function wired() {
        const setViewedArea = vi.fn();
        const m = {
            gameId: 'g',
            gameState: { locationId: 'meadow' },
            manifest: { locations: { cave: { name: 'Cave', map: { layers: [] } } } },
            shell: { setViewedArea, viewedArea: null, followMemo: { now: { current: false } } },
            live: { showSpotlight: vi.fn() },
        } as never;
        return { open: openPlaceOf(m).open, setViewedArea };
    }
    it('opens the place on the floor the exit names', () => {
        const w = wired();
        w.open('cave', { placeId: 'meadow' }, exit('s', { opensPlace: 'cave', opensFloor: 'c2' }));
        expect(w.setViewedArea).toHaveBeenCalledWith(expect.objectContaining({ layerId: 'c2' }));
    });
});
