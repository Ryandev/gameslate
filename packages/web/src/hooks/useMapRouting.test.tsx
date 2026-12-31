import type { MapLayer, MapTrail, Position3D } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { NavMap } from '../nav/navMap.js';
import { renderHook } from '../testing/renderHook.js';
import { useMapRouting } from './useMapRouting.js';

/* MAP-624 (#1169): whether a route goes up or down a floor is asked of the player as a world point,
 * where a floor shifts its rooms. */

const plan = vi.fn((_from: unknown, _to: unknown, _canPass: unknown) => null);
vi.mock('./useNavMap.js', () => ({
    useNavMap: () => ({
        /* a test's own stand-in: the route is planned and its floors asked of it */
        nav: { plan, areaAt: () => 'a', layerAt: () => undefined } as unknown as NavMap,
        problem: null,
        retry: () => undefined,
    }),
}));

const layer: MapLayer = {
    id: 'f1',
    name: 'Floor',
    priority: 0,
    rooms: [7, 8],
    svg: 'f.svg',
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [],
    roomShift: { '7': [1000, 0] },
};
const trail: MapTrail = {
    label: 'to the door',
    waypoints: [{ world: [1055, 0, 0], label: 'Door' }],
};
const at = (roomId: number): Position3D => ({ x: 5, y: 2, z: 3, headingDeg: 0, roomId });

function routeFrom(position: Position3D) {
    const ref = <T,>(current: T) => ({ current });
    const p = {
        gameId: 'game',
        gameState: null,
        localNavs: undefined,
        mapConfig: { viewBox: [100, 100] as [number, number], hysteresisMs: 0, layers: [layer] },
        mapOptions: { showWalkedTrail: false },
        activeTrail: null,
        unitsPerMeter: 10,
        positionRef: ref<Position3D | null>(position),
        trailRef: ref<Position3D[]>([]),
        place: { title: 'Place' },
    };
    const v = {
        angles3dRef: ref({ yawDeg: 0, pitchDeg: 90 }),
        pivotYRef: ref(0),
        camera: {
            camRef: ref({ zoom: 1, panX: 0, panY: 0, follow: false }),
            geomRef: ref({ stW: 100, stH: 100, vpW: 100, vpH: 100 }),
            clampPan: (_z: number, panX: number, panY: number) => ({ panX, panY }),
            applyCameraDom: () => undefined,
        },
    };
    const el = {
        stage: ref(null),
        playerPin: ref(null),
        walkedLine: ref(null),
        routePath: ref(null),
        routeCasing: ref(null),
        wayfindArrow: ref(null),
        wayfindDist: ref(null),
    };
    /* a test's own stand-ins for the map's props, view and elements: the hook reads only these members */
    const hook = renderHook(() =>
        useMapRouting(p as never, {
            activeLayer: layer,
            playerLayer: layer,
            localAssetsRev: '',
            v: v as never,
            el: el as never,
        }),
    );
    plan.mockClear();
    hook.result.current.routeChangesFloor(trail);
    return plan.mock.calls[0]?.[0];
}

describe('MAP-624: a route is asked from the player as a world point', () => {
    it('starts at the shifted spot', () => {
        expect(routeFrom(at(7))).toEqual({ layer: 'f1', world: [1005, 2, 3] });
    });

    it('asks nothing from a room the table lacks', () => {
        expect(routeFrom(at(8))).toBeUndefined();
    });
});
