import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@gameslate/sdk';
import { FADE_MS } from '../hooks/useFloorCrossfade.js';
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

function fakeCamera(centre: { u: number; v: number }, zoom: number, follow = false) {
    const calls: string[] = [];
    const camera: FloorCamera = {
        camRef: { current: { zoom, follow } },
        stageCenterPoint: () => centre,
        centerOnMapPointAtZoom: (u, v, z) => calls.push(`at ${u},${v} x${z}`),
        centerOnMapPoint: (u, v) => calls.push(`centre ${u},${v}`),
    };
    return { camera, calls };
}

let host: HTMLDivElement;
let root: Root;

function show(layer: MapLayer, camera: FloorCamera, tilted = false) {
    act(() =>
        root.render(
            <MapBaseFloors
                layer={layer}
                base={base(layer)}
                viewBox={VB}
                tilted={tilted}
                camera={camera}
            />,
        ),
    );
}

const live = () => host.querySelector('.map-floor-layer:not(.is-leaving)');
const leaving = () => host.querySelector<HTMLElement>('.map-floor-layer.is-leaving');

describe('MapBaseFloors', () => {
    beforeEach(() => {
        vi.useFakeTimers();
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
        expect(live()?.classList.contains('is-fading-in')).toBe(false);
        expect(leaving()).toBeNull();
    });

    it('MAP-335: tapping to a floor in one frame fades the old one out and the new one in, for the fade time', () => {
        const { camera, calls } = fakeCamera({ u: 300, v: 200 }, 3);
        show(floor('b1'), camera);
        show(floor('f1'), camera);
        expect(live()?.querySelector('img')?.getAttribute('alt')).toBe('f1');
        expect(live()?.classList.contains('is-fading-in')).toBe(true);
        expect(leaving()?.querySelector('img')?.getAttribute('alt')).toBe('b1');
        expect(leaving()?.getAttribute('aria-hidden')).toBe('true');
        expect(leaving()?.style.animationDuration).toBe(`${FADE_MS}ms`);
        expect(live()?.getAttribute('style')).toContain(`animation-duration: ${FADE_MS}ms`);
        /* one frame: the camera is not moved, and nothing is put on the old drawing */
        expect(calls).toEqual([]);
        expect(leaving()?.style.transform).toBe('');
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(leaving()).toBeNull();
        expect(live()?.classList.contains('is-fading-in')).toBe(false);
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
        expect(live()?.classList.contains('is-fading-in')).toBe(false);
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
        expect(live()?.classList.contains('is-fading-in')).toBe(false);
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
});
