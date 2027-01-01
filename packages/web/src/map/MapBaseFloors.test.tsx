import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { FADE_MS, HOLD_LIMIT_MS } from '../hooks/useFloorCrossfade.js';
import { MapBaseFloors, leavingProps, type FloorCamera } from './MapBaseFloors.js';
import type { BaseMapProps } from './MapLayers.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const VB: [number, number] = [1000, 800];
const SHARED: MapLayer['affine'] = [1, 0, 0, 0, 1, 0];
const SCALED: MapLayer['affine'] = [2, 0, -100, 0, 2, -50];
const TURNED: MapLayer['affine'] = [0, -1, 800, 1, 0, 0];

const floor = (id: string, affine: MapLayer['affine'] = SHARED): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine,
    headingOffsetDeg: 0,
    headingSign: 1,
    yRange: id === 'b1' ? [0, 10] : [10, 20],
    landmarks: [
        { id: 'p', label: 'p', world: [100, 0, 100] },
        { id: 'q', label: 'q', world: [300, 0, 100] },
        { id: 'r', label: 'r', world: [200, 0, 400] },
    ],
});

/* a picture, so the floor drawn is readable from its alt text */
const base = (layer: MapLayer): BaseMapProps => ({
    kind: 'rendered',
    view: { layer, vbW: VB[0], vbH: VB[1], angles: { yawDeg: 0, pitchDeg: 90 } },
    gameId: 'g',
    assetRev: '',
    imageExt: 'webp',
    tilted: false,
    renderedUrl: `/${layer.id}.webp`,
    rawSvgUrl: `${layer.id}.svg`,
    plan: null,
    cellView: () => 'shown',
    onCenterYLoaded: () => undefined,
});

function fakeCamera(
    centre: { u: number; v: number },
    zoom: number,
    follow = false,
    onScreen = true,
) {
    const calls: string[] = [];
    const camera: FloorCamera = {
        camRef: { current: { zoom, follow } },
        stageCenterPoint: () => centre,
        centerOnMapPointAtZoom: (u, v, z) => calls.push(`at ${u},${v} x${z}`),
        centerOnMapPoint: (u, v) => calls.push(`centre ${u},${v}`),
        isMapPointOnScreen: () => onScreen,
        playerPoint: () => null,
        arrival: null,
    };
    return { camera, calls };
}

let host: HTMLDivElement;
let root: Root;

let place: unknown = 'temple';
function show(
    layer: MapLayer,
    camera: FloorCamera,
    tilted = false,
    over: Partial<BaseMapProps> = {},
) {
    act(() =>
        root.render(
            <MapBaseFloors
                layer={layer}
                place={place}
                base={{ ...base(layer), ...over }}
                viewBox={VB}
                tilted={tilted}
                camera={camera}
            />,
        ),
    );
}

/* jsdom draws no picture: whether the pictures are drawn (img.complete) is the test's to say */
let picturesDrawn = true;
Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    configurable: true,
    get: () => picturesDrawn,
});
const drawPictures = () =>
    act(() => {
        picturesDrawn = true;
        for (const img of host.querySelectorAll('img, image')) img.dispatchEvent(new Event('load'));
    });

const live = () => host.querySelector('.map-floor-layer:not(.is-leaving)');
const leaving = () => host.querySelector<HTMLElement>('.map-floor-layer.is-leaving');

describe('MapBaseFloors', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        picturesDrawn = true;
        place = 'temple';
        host = document.createElement('div');
        root = createRoot(host);
    });
    afterEach(() => {
        act(() => root.unmount());
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('MAP-335: one floor is drawn, in a layer that is not fading', () => {
        show(floor('b1'), fakeCamera({ u: 0, v: 0 }, 1).camera);
        expect(live()?.querySelector('img')?.getAttribute('alt')).toBe('b1');
        expect(live()?.className).toBe('map-floor-layer');
        expect(leaving()).toBeNull();
    });

    it('MAP-335: tapping to a floor in one frame fades the old one out and the new one in, for the fade time', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        expect(live()?.querySelector('img')?.getAttribute('alt')).toBe('f1');
        expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
        expect(leaving()?.querySelector('img')?.getAttribute('alt')).toBe('b1');
        expect(leaving()?.getAttribute('aria-hidden')).toBe('true');
        expect(leaving()?.style.animationDuration).toBe(`${FADE_MS}ms`);
        /* the new floor lies whole underneath: never faded (MAP-438) */
        expect(live()?.className).toBe('map-floor-layer');
        expect(live()?.getAttribute('style')).toBeNull();
        /* one frame: the camera is not moved, and nothing is put on the old drawing */
        expect(calls).toEqual([]);
        expect(leaving()?.style.transform).toBe('');
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(leaving()).toBeNull();
        expect(live()?.className).toBe('map-floor-layer');
    });

    it('MAP-429: a second tap mid-fade makes new layer elements, so both fades start again', () => {
        const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        const [liveBefore, leavingBefore] = [live(), leaving()];
        act(() => {
            vi.advanceTimersByTime(FADE_MS / 2);
        });
        show(floor('f2'), camera);
        expect(leaving()?.querySelector('img')?.getAttribute('alt')).toBe('f1');
        expect(live()?.querySelector('img')?.getAttribute('alt')).toBe('f2');
        expect(live()).not.toBe(liveBefore);
        expect(leaving()).not.toBe(leavingBefore);
        /* the fade runs its whole time again */
        act(() => {
            vi.advanceTimersByTime(FADE_MS - 1);
        });
        expect(leaving()).not.toBeNull();
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(leaving()).toBeNull();
    });

    it('MAP-334: floors at another scale keep the place and zoom: the camera is moved, the old drawing placed', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1', SCALED), camera);
        expect(calls).toEqual(['at 500,350 x1.5']);
        expect(leaving()?.style.transform).toContain('matrix(2, 0, 0, 2, 0, 0)');
    });

    it('MAP-335: the floor leaving never sets the mesh pivot the new floor turns around', () => {
        const seen: number[] = [];
        const props = { ...base(floor('b1')), onCenterYLoaded: (y: number) => seen.push(y) };
        leavingProps(props).onCenterYLoaded(7);
        expect(seen).toEqual([]);
        props.onCenterYLoaded(7);
        expect(seen).toEqual([7]);
    });

    it('MAP-336: floors that do not marry change at once, with no fade and no camera move', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1', TURNED), camera);
        expect(live()?.querySelector('img')?.getAttribute('alt')).toBe('f1');
        expect(leaving()).toBeNull();
        expect(live()?.className).toBe('map-floor-layer');
        expect(calls).toEqual([]);
    });

    it('MAP-337: after the fade, a place off the new floor moves to the floor, not before', () => {
        /* the new floor's landmarks are in the top left; the place kept is far from them */
        const { camera, calls } = fakeCamera({ u: 900, v: 700 }, 2);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        expect(calls).toEqual([]);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls).toEqual(['centre 200,250']);
    });

    it('MAP-337: a place on the new floor is left where it is', () => {
        const { camera, calls } = fakeCamera({ u: 200, v: 200 }, 2);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls).toEqual([]);
    });

    it('MAP-338: with reduce motion there is no fade, but the place and zoom are kept', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1', SCALED), camera);
        expect(leaving()).toBeNull();
        expect(live()?.className).toBe('map-floor-layer');
        expect(calls).toEqual(['at 500,350 x1.5']);
    });

    it('MAP-339: tilted or turned, a change of floor is as it was', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera, true);
        show(floor('f1', SCALED), camera, true);
        expect(leaving()).toBeNull();
        expect(calls).toEqual([]);
    });

    it('MAP-334: while following the player, the follow keeps the view', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3, true);
        show(floor('b1'), camera);
        show(floor('f1', SCALED), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls).toEqual([]);
    });

    it('MAP-437: the old floor stays whole while the new picture is not drawn, then fades', () => {
        const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        picturesDrawn = false;
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS * 3);
        });
        expect(leaving()).not.toBeNull();
        expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
        drawPictures();
        expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(leaving()).toBeNull();
    });

    it('MAP-437: a picture that never comes holds the old floor only up to the limit', () => {
        const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        picturesDrawn = false;
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS + FADE_MS);
        });
        expect(leaving()).toBeNull();
    });

    it('MAP-336: a floor of another place never shows the old place over it', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        place = 'town';
        show(floor('f1'), camera);
        expect(leaving()).toBeNull();
        expect(calls).toEqual([]);
    });

    it('MAP-315: a tapped way keeps the view when its far end is on the screen, after the fade', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3, false, true);
        show(floor('b1'), camera);
        camera.arrival = { layerId: 'f1', x: 700, z: 600 };
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls).toEqual([]);
        expect(camera.arrival).toBeNull();
    });

    it('MAP-315: a tapped way whose far end is off the screen is moved to once the fade is over', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3, false, false);
        show(floor('b1'), camera);
        camera.arrival = { layerId: 'f1', x: 700, z: 600 };
        show(floor('f1'), camera);
        expect(calls).toEqual([]);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls).toEqual(['centre 700,600']);
    });

    describe('MAP-466: the old floor is held for every way the Map draws a floor', () => {
        const plan = {
            shapes: [
                {
                    kind: 'rect' as const,
                    paint: {},
                    cell: 'c1',
                    attrs: { x: '0', y: '0', width: '9', height: '9' },
                },
            ],
            cellAreas: [],
            activePolys: [],
        };
        /* each kind's new floor, as it is while its picture or its plan is still on the way */
        const KINDS: [string, (layer: MapLayer) => Partial<BaseMapProps>][] = [
            ['rendered (an <img>)', () => ({})],
            [
                'rendered-cells (an SVG <image>)',
                () => ({ kind: 'rendered-cells', plan, renderedUrl: '/cells.webp' }),
            ],
        ];
        it.each(KINDS)('MAP-466: %s is held until its picture is drawn, then fades', (_k, over) => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            show(floor('b1'), camera);
            picturesDrawn = false;
            show(floor('f1'), camera, false, over(floor('f1')));
            act(() => {
                vi.advanceTimersByTime(FADE_MS * 3);
            });
            expect(leaving()).not.toBeNull();
            expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
            drawPictures();
            expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
        });

        it('MAP-466: an SVG <image> that says load is drawn, probe or no', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            const cells = { kind: 'rendered-cells', plan, renderedUrl: '/cells.webp' } as const;
            show(floor('b1'), camera);
            picturesDrawn = false;
            show(floor('f1'), camera, false, cells);
            expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
            /* the load event on the <image> alone: nothing else tells the probe it is done */
            act(() => {
                host.querySelector('image')?.dispatchEvent(new Event('load'));
            });
            expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
        });

        it('MAP-466, MAP-598: a floor whose mesh is being read holds the old one until it is', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            const over = (meshPending: boolean) => ({ kind: 'mesh' as const, meshPending });
            show(floor('b1'), camera);
            show(floor('f1'), camera, false, over(true));
            act(() => {
                vi.advanceTimersByTime(FADE_MS * 3);
            });
            expect(leaving()).not.toBeNull();
            expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
        });

        it('MAP-598: a floor whose mesh did not load has no canvas and does not hold the old one', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            const over = (meshUnread: boolean) => ({
                kind: 'mesh' as const,
                gameId: 'g',
                meshUnread,
            });
            show(floor('b1'), camera);
            show(floor('f1'), camera, false, over(true));
            act(() => {
                vi.advanceTimersByTime(FADE_MS + 20);
            });
            expect(leaving()).toBeNull();
            expect(host.querySelector('.map-webgl-canvas')).toBeNull();
            show(floor('f1'), camera, false, over(false));
            expect(host.querySelector('.map-webgl-canvas')).not.toBeNull();
        });

        it('MAP-466: a floor whose plan is being fetched holds the old one until it comes', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            show(floor('b1'), camera);
            /* hidden rooms, plan not fetched: the base kind is none and the layer is empty */
            show(floor('f1'), camera, false, { kind: 'none', plan: null, planPending: true });
            act(() => {
                vi.advanceTimersByTime(FADE_MS * 3);
            });
            expect(leaving()).not.toBeNull();
            expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
            /* the plan arrives: the cells' picture is now what it waits for */
            picturesDrawn = false;
            show(floor('f1'), camera, false, {
                kind: 'rendered-cells',
                plan,
                renderedUrl: '/cells.webp',
            });
            expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
            drawPictures();
            expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
        });

        it('MAP-466: a plan that never comes holds the old floor only up to the limit', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            show(floor('b1'), camera);
            show(floor('f1'), camera, false, { kind: 'none', plan: null, planPending: true });
            act(() => {
                vi.advanceTimersByTime(HOLD_LIMIT_MS + FADE_MS);
            });
            expect(leaving()).toBeNull();
        });

        it('MAP-466: a floor that has no plan to wait for (none, not pending) is not held', () => {
            const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
            show(floor('b1'), camera);
            show(floor('f1'), camera, false, { kind: 'none', plan: null });
            act(() => {
                vi.advanceTimersByTime(FADE_MS + 20);
            });
            expect(leaving()).toBeNull();
        });
    });

    it('MAP-467: a second tap while the first is awaited holds the last floor drawn', () => {
        const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
        const alt = (layer: MapLayer) => host.querySelector(`.is-leaving img[alt="${layer.id}"]`);
        show(floor('b1'), camera);
        picturesDrawn = false;
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(alt(floor('b1'))).not.toBeNull();
        /* f1 was never drawn: tapping on to f2 holds b1, not the blank f1 */
        show(floor('f2'), camera);
        expect(alt(floor('b1'))).not.toBeNull();
        expect(alt(floor('f1'))).toBeNull();
        expect(leaving()?.classList.contains('is-fading-out')).toBe(false);
        drawPictures();
        expect(leaving()?.classList.contains('is-fading-out')).toBe(true);
    });

    it('MAP-467: a floor that was drawn is held as before when it is left', () => {
        const { camera } = fakeCamera({ u: 300, v: 200 }, 3);
        const alt = (layer: MapLayer) => host.querySelector(`.is-leaving img[alt="${layer.id}"]`);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        act(() => {
            vi.advanceTimersByTime(FADE_MS * 2);
        });
        expect(leaving()).toBeNull();
        show(floor('f2'), camera);
        expect(alt(floor('f1'))).not.toBeNull();
    });
});
