import type { MapLayer, Position3D } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { drawFrame, type AnimationEnv, type LoopState } from './useMapAnimation.js';
import type { NavMap } from '../nav/navMap.js';

/* MAP-624 (#1169): on a floor with `roomShift` the player's room-unit spot is moved by their
 * room's shift to the world the pins are in, and the route, the arrow and the readout take that. */

const base: MapLayer = {
    id: 'f1',
    name: 'Floor',
    priority: 0,
    rooms: [7, 8],
    svg: 'f.svg',
    affine: [2, 0, 0, 0, 2, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [],
    roomShift: { '7': [1000, 0] },
};
const plain: MapLayer = { ...base };
delete plain.roomShift;
const DEST: [number, number, number] = [1005, 0, 100];
const player = (roomId: number): Position3D => ({ x: 5, y: 0, z: 0, headingDeg: 0, roomId });

const fakeNav = () => {
    const areaAt = vi.fn((_layer: string, _x: number, _z: number, _y: number) => 'a');
    /* a test's own stand-in: the loop reads only these three members of a navigation map */
    const nav = { areaAt, layerAt: () => undefined, plan: () => null } as unknown as NavMap;
    return { nav, areaAt };
};

function frame(layer: MapLayer, at: Position3D, nav: NavMap | null = null) {
    const arrow = { style: { transform: '' } };
    const label = { textContent: '' };
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const env = {
        layer,
        layers: [layer],
        playerLayer: layer,
        vbW: 4000,
        vbH: 3000,
        showWalkedTrail: false,
        trail: { label: 'to the door', waypoints: [{ world: DEST, label: 'Door' }] },
        unitsPerMeter: 10,
        positionRef: { current: at },
        trailRef: { current: [] },
        angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
        pivotYRef: { current: 0 },
        camRef: { current: { zoom: 1, panX: 0, panY: 0, follow: false } },
        geomRef: { current: { stW: 4000, stH: 3000, vpW: 4000, vpH: 3000 } },
        stageElRef: { current: null },
        pinElRef: { current: document.createElement('div') },
        walkedLineRef: { current: null },
        aiRoutePathRef: { current: path },
        aiRouteCasingRef: { current: null },
        wayfindArrowRef: { current: arrow },
        wayfindDistRef: { current: label },
        clampPan: (_z: number, panX: number, panY: number) => ({ panX, panY }),
        applyCameraDom: () => undefined,
        nav,
        canPass: () => true,
        onFloorChanges: () => undefined,
    };
    const st: LoopState = {
        smoothU: null,
        smoothV: null,
        lastTrailKey: '',
        planned: null,
        floorKey: null,
    };
    /* a test's own fake of the loop's environment: a frame reads only these members */
    drawFrame(fake(env), st);
    return { arrow, label, d: path.getAttribute('d') };
}
const fake = (env: object) => env as unknown as AnimationEnv;

describe('MAP-624: the route, the arrow and the readout are from the player as a world point', () => {
    it('the readout is the distance from the shifted spot, not from the room-unit one', () => {
        /* from (1005, 0) to (1005, 100): 100 units, 10 m; from the room's own (5, 0) it was 1000 away */
        expect(frame(base, player(7)).label.textContent).toBe('10m');
    });

    it('the arrow bears from the shifted spot', () => {
        expect(frame(base, player(7)).arrow.style.transform).toBe('rotate(180.0deg)');
    });

    it('the route line starts at the shifted spot', () => {
        expect(frame(base, player(7)).d).toBe('M 2010.0,0.0 L 2010.0,200.0');
    });

    it('a walked route starts in the area at the shifted spot, and is as long as from there', () => {
        const { nav, areaAt } = fakeNav();
        const out = frame(base, player(7), nav);
        expect(areaAt).toHaveBeenCalledWith('f1', 1005, 0, 0);
        expect(out.label.textContent).toBe('10m');
    });

    it('a room the table lacks gives no start, no arrow and no readout', () => {
        const { nav, areaAt } = fakeNav();
        const out = frame(base, player(8), nav);
        expect(out).toMatchObject({ d: '', label: { textContent: '' } });
        expect(out.arrow.style.transform).toBe('');
        expect(areaAt).not.toHaveBeenCalled();
    });

    it('a floor without the field is as before: from the spot the game gives', () => {
        const out = frame(plain, player(7));
        expect(out.label.textContent).toBe('100m');
        expect(out.d).toBe('M 10.0,0.0 L 2010.0,200.0');
    });
});
