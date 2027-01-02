import { act, createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { projectWorldToMap3D } from '../map/map-projection.js';
import { useMapGestures } from './useMapGestures.js';
import { updateMarker, type AnimationEnv, type LoopState } from './useMapAnimation.js';
import { useMapView, useTiltOf } from './useMapView.js';

/* MAP-650: what is between the fingers stays there while the map is turned or tilted. Everything here goes
 * through the real gestures, camera and projection; a spot is where the pins' own projection draws it. */

const PAGE = { width: 1180, height: 700, left: 20, top: 100 };
const [VB_W, VB_H] = [200, 150];
/* the page's pixels are rounded nowhere here: what is left is the gesture's own arithmetic */
const NEAR_PX = 0.5;

const base = oneLayerMap([]).layers[0];
if (!base) throw new Error('no layer');
const floor: MapLayer = { ...base, affine: [1, 0, 0, 0, 1, 0] };
const place = { ...oneLayerMap([]), viewBox: [VB_W, VB_H] as [number, number], layers: [floor] };

type At = readonly [number, number];
type View = ReturnType<typeof useMapView>;

function mount(canTilt = false) {
    const out: { view?: View; layFlat?: () => void; drawn: number } = { drawn: 0 };
    const stage = document.createElement('div');
    Object.defineProperty(stage, 'clientWidth', { value: PAGE.width });
    Object.defineProperty(stage, 'clientHeight', { value: PAGE.height });
    stage.getBoundingClientRect = () => new DOMRect(PAGE.left, PAGE.top, PAGE.width, PAGE.height);
    document.body.append(stage);
    const stageRef = { current: stage };
    const viewport = createRef<HTMLDivElement>();
    function Probe() {
        const [isFlat, setFlat] = useState(false);
        out.layFlat = () => setFlat(true);
        out.drawn++;
        const v = useMapView({
            mapConfig: place,
            placeViewBox: place.viewBox,
            mapOptions: { ...props().mapOptions, enable3dGestures: true },
            playerHere: true,
            positionRef: { current: null },
            gameId: null,
            registryBaseUrl: '',
            activeLayer: floor,
            setManualLayerId: () => undefined,
            localAssetsRev: '',
            localImageExt: 'webp',
            stageElRef: stageRef,
            viewportElRef: viewport,
        });
        useTiltOf(v, { tilts: canTilt, isFlat });
        out.view = v;
        useMapGestures({
            stageElRef: stageRef,
            camRef: v.camera.camRef,
            applyCameraDom: v.camera.applyCameraDom,
            syncHudState: v.camera.syncHudState,
            clampPan: v.camera.clampPan,
            tookZoom: v.camera.tookZoom,
            tookDrag: v.camera.tookDrag,
            angles3dRef: v.angles3dRef,
            turnTo: v.turnByHand,
            gesturesEnabledRef: v.gesturesEnabledRef,
            canTiltRef: v.canTiltRef,
            recomputeStageGeometryRef: v.recomputeStageGeometryRef,
            zoomAroundPointRef: v.zoomAroundPointRef,
            suppressTapUntilRef: { current: 0 },
            openNoteAtClientPosRef: { current: null },
            bareTapRef: { current: null },
        });
        return null;
    }
    render(<Probe />);
    const view = () => {
        if (!out.view) throw new Error('not rendered');
        return out.view;
    };
    /** where on the page a spot of the floor is drawn */
    const drawnAt = ([x, z]: At): At => {
        const { camera, view3d } = view();
        const { u, v } = projectWorldToMap3D(view3d, { x, y: 0, z });
        const { vpW, vpH } = camera.geomRef.current;
        const c = camera.camRef.current;
        return [
            PAGE.left + c.panX + (u / VB_W) * vpW * c.zoom,
            PAGE.top + c.panY + (v / VB_H) * vpH * c.zoom,
        ];
    };
    /** zoomed so that the spot is in the middle of the page, Follow off */
    const lookAt = ([x, z]: At, zoom: number) =>
        act(() => view().camera.centerOnMapPointAtZoom(x, z, zoom));
    /* the player's arrow as the animation loop draws it, a frame at a time */
    const arrow = document.createElement('div');
    const loop: LoopState = {
        smoothU: null,
        smoothV: null,
        lastTrailKey: '',
        planned: null,
        floorKey: null,
    };
    /** draws the player at a spot for one frame; answers where on the page the arrow is */
    const drawArrow = ([x, z]: At): At => {
        const { camera, angles3dRef, pivotYRef } = view();
        const env = {
            layer: floor,
            vbW: VB_W,
            vbH: VB_H,
            angles3dRef,
            pivotYRef,
            camRef: camera.camRef,
            geomRef: camera.geomRef,
            stageElRef: stageRef,
            pinElRef: { current: arrow },
            clampPan: camera.clampPan,
            applyCameraDom: camera.applyCameraDom,
        } as unknown as AnimationEnv;
        updateMarker(env, loop, { x, y: 0, z, headingDeg: 0 });
        const { vpW, vpH } = camera.geomRef.current;
        const c = camera.camRef.current;
        return [
            PAGE.left + c.panX + (parseFloat(arrow.style.left) / 100) * vpW * c.zoom,
            PAGE.top + c.panY + (parseFloat(arrow.style.top) / 100) * vpH * c.zoom,
        ];
    };
    const layFlat = () => act(() => out.layFlat?.());
    return { stage, view, drawnAt, lookAt, drawArrow, layFlat, timesDrawn: () => out.drawn };
}

/* what the page's next frame runs */
let frames: FrameRequestCallback[] = [];
const nextFrame = () =>
    act(() => {
        const due = frames;
        frames = [];
        for (const run of due) run(0);
    });

function fire(stage: HTMLElement, type: 'touchstart' | 'touchmove' | 'touchend', pts: At[]) {
    const list = pts.map(([x, y], i) => ({ identifier: i, target: stage, clientX: x, clientY: y }));
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: list });
    Object.defineProperty(e, 'changedTouches', { value: list });
    stage.dispatchEvent(e);
}

const SPREAD_PX = 90;
const fingers = ([x, y]: At, deg: number): At[] => {
    const rad = (deg * Math.PI) / 180;
    const [dx, dy] = [SPREAD_PX * Math.cos(rad), SPREAD_PX * Math.sin(rad)];
    return [
        [x - dx, y - dy],
        [x + dx, y + dy],
    ];
};
/** Two fingers either side of `at`, turned by `deg` in the steps a hand gives. */
function twist(stage: HTMLElement, at: At, deg: number, eachFrame = () => {}) {
    act(() => fire(stage, 'touchstart', fingers(at, 0)));
    /* past the first degrees, which turn nothing (a pinch isn't perfectly straight) */
    const step = Math.sign(deg) * 5;
    for (let now = step; Math.abs(now) <= Math.abs(deg); now += step) {
        act(() => fire(stage, 'touchmove', fingers(at, now)));
        nextFrame();
        eachFrame();
    }
    act(() => fire(stage, 'touchend', []));
}

const apart = (a: At, b: At) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const MIDDLE: At = [PAGE.left + PAGE.width / 2, PAGE.top + PAGE.height / 2];
const isOnPage = ([x, y]: At) =>
    x > PAGE.left && y > PAGE.top && x < PAGE.left + PAGE.width && y < PAGE.top + PAGE.height;

beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

describe('MAP-650: the spot between the fingers stays where it is as the map turns', () => {
    it.each([2, 3, 5, 8])('turned 45 degrees at %i times, off the centre', zoom => {
        const m = mount();
        m.lookAt([50, 110], zoom);
        const before = m.drawnAt([50, 110]);
        twist(m.stage, before, 45);
        expect(m.view().angles3d.yawDeg).toBe(315);
        expect(m.view().camera.camRef.current.zoom).toBeCloseTo(zoom);
        expect(apart(m.drawnAt([50, 110]), before)).toBeLessThan(NEAR_PX);
    });

    it('with the fingers away from the middle of the page, and turned right round', () => {
        const m = mount();
        m.lookAt([140, 40], 8);
        const spot: At = [143, 37];
        const before = m.drawnAt(spot);
        expect(apart(before, MIDDLE)).toBeGreaterThan(80);
        for (const _ of [1, 2, 3, 4]) {
            twist(m.stage, before, -90);
            expect(apart(m.drawnAt(spot), before)).toBeLessThan(NEAR_PX);
        }
    });

    it('goes with the fingers as they turn and move at once', () => {
        const m = mount();
        m.lookAt([140, 40], 8);
        const from = m.drawnAt([140, 40]);
        act(() => fire(m.stage, 'touchstart', fingers(from, 0)));
        for (let i = 1; i <= 15; i++)
            act(() =>
                fire(m.stage, 'touchmove', fingers([from[0] + 4 * i, from[1] - 3 * i], 3 * i)),
            );
        nextFrame();
        expect(apart(m.drawnAt([140, 40]), [from[0] + 60, from[1] - 45])).toBeLessThan(NEAR_PX);
    });

    it('on a 3D floor: turned while tilted, and tilted', () => {
        const m = mount(true);
        m.lookAt([50, 110], 8);
        act(() => m.view().turnTo({ yawDeg: 20, pitchDeg: 46 }));
        const before = m.drawnAt([50, 110]);
        expect(apart(before, MIDDLE)).toBeLessThan(NEAR_PX);
        twist(m.stage, before, 45);
        expect(m.view().angles3d).toEqual({ yawDeg: 335, pitchDeg: 46 });
        expect(apart(m.drawnAt([50, 110]), before)).toBeLessThan(NEAR_PX);
        /* both fingers down the page by 20 px a time: flatter, about where they were each time */
        act(() => fire(m.stage, 'touchstart', fingers(before, 0)));
        act(() => fire(m.stage, 'touchmove', fingers([before[0], before[1] + 20], 0)));
        nextFrame();
        expect(m.view().angles3d.pitchDeg).toBe(53);
        expect(apart(m.drawnAt([50, 110]), before)).toBeLessThan(NEAR_PX);
    });

    it('in every corner of the floor: a spot that was on the page stays on it', () => {
        for (const spot of [
            [3, 3],
            [197, 3],
            [3, 147],
            [197, 147],
            [100, 2],
        ] satisfies At[])
            for (const zoom of [3, 8]) {
                const m = mount();
                m.lookAt(spot, zoom);
                const before = m.drawnAt(spot);
                expect(isOnPage(before)).toBe(true);
                for (const _ of [1, 2, 3, 4, 5, 6, 7, 8]) {
                    twist(m.stage, m.drawnAt(spot), 45);
                    expect(isOnPage(m.drawnAt(spot))).toBe(true);
                }
            }
    });

    it('a corner turned out of the box the floor filled is held by the floor’s own edge, not that box’s', () => {
        const m = mount();
        m.lookAt([3, 3], 8);
        const before = m.drawnAt([3, 3]);
        twist(m.stage, before, 45);
        expect(apart(m.drawnAt([3, 3]), before)).toBeLessThan(NEAR_PX);
    });
});

describe('MAP-650: turned another way, what is in the middle of the page stays there', () => {
    it('by the North and Tilt buttons', () => {
        const m = mount(true);
        m.lookAt([50, 110], 8);
        for (const to of [
            { yawDeg: 24, pitchDeg: 46 },
            { yawDeg: 310, pitchDeg: 90 },
            { yawDeg: 0, pitchDeg: 90 },
        ]) {
            act(() => m.view().turnTo(to));
            expect(m.view().angles3d).toEqual(to);
            expect(apart(m.drawnAt([50, 110]), MIDDLE)).toBeLessThan(NEAR_PX);
        }
    });

    it('by shift and a drag of the mouse', () => {
        const m = mount();
        m.lookAt([50, 110], 8);
        const mouse = (type: string, x: number) =>
            new MouseEvent(type, { bubbles: true, shiftKey: true, clientX: x, clientY: 300 });
        act(() => void m.stage.dispatchEvent(mouse('mousedown', 300)));
        for (let x = 310; x <= 400; x += 10)
            act(() => void window.dispatchEvent(mouse('mousemove', x)));
        nextFrame();
        expect(m.view().angles3d.yawDeg).toBeCloseTo(45);
        expect(apart(m.drawnAt([50, 110]), MIDDLE)).toBeLessThan(NEAR_PX);
    });
});

describe('MAP-650: what the turn leaves alone', () => {
    it('the whole map stays in the middle', () => {
        const m = mount();
        const { panX, panY } = m.view().camera.camRef.current;
        twist(m.stage, [300, 250], 45);
        expect(m.view().angles3d.yawDeg).toBe(315);
        const now = m.view().camera.camRef.current;
        expect(now.zoom).toBeCloseTo(1);
        expect(apart([now.panX, now.panY], [panX, panY])).toBeLessThan(NEAR_PX);
    });

    it('with Follow on the pan is Follow’s, which keeps the player in the middle', () => {
        const m = mount();
        m.lookAt([50, 110], 8);
        m.view().camera.camRef.current.follow = true;
        const { panX, panY } = m.view().camera.camRef.current;
        act(() => m.view().turnTo({ yawDeg: 45, pitchDeg: 90 }));
        expect(m.view().camera.camRef.current).toMatchObject({ follow: true, panX, panY });
    });

    it('a view the Map set by itself is still its own: turned, it opens again as it would have', () => {
        const m = mount();
        m.lookAt([50, 110], 8);
        act(() => m.view().turnTo({ yawDeg: 45, pitchDeg: 90 }));
        expect(m.view().camera.camRef.current.zoom).toBe(8);
        act(() => m.view().camera.openFloor());
        expect(m.view().camera.camRef.current.zoom).toBe(1);
    });
});

/* the arrow's place is written in hundredths of a percent of a drawing some 7,000 px wide */
const ARROW_NEAR_PX = 1;
const CORNERS = [
    [6, 140],
    [6, 10],
    [194, 10],
    [194, 140],
] satisfies At[];

describe('MAP-650: the player’s arrow turns with the map', () => {
    it.each(CORNERS)(
        'in the corner at %i, %i it is on its spot in every frame of the turn',
        (x, z) => {
            for (const zoom of [2, 8])
                for (const follow of [false, true]) {
                    const m = mount();
                    m.lookAt([x, z], zoom);
                    m.view().camera.camRef.current.follow = follow;
                    m.drawArrow([x, z]);
                    let most = 0;
                    for (const _ of [1, 2, 3, 4, 5, 6, 7, 8])
                        twist(m.stage, MIDDLE, 45, () => {
                            const arrow = m.drawArrow([x, z]);
                            most = Math.max(most, apart(arrow, m.drawnAt([x, z])));
                        });
                    expect(most).toBeLessThan(ARROW_NEAR_PX);
                    expect(isOnPage(m.drawArrow([x, z]))).toBe(true);
                }
        },
    );

    it('followed, it stays in the middle of the page while the map turns about it', () => {
        const m = mount();
        m.lookAt([60, 100], 8);
        m.view().camera.camRef.current.follow = true;
        expect(apart(m.drawArrow([60, 100]), MIDDLE)).toBeLessThan(ARROW_NEAR_PX);
        let most = 0;
        twist(m.stage, [300, 250], 90, () => {
            most = Math.max(most, apart(m.drawArrow([60, 100]), MIDDLE));
        });
        expect(m.view().angles3d.yawDeg).toBe(270);
        expect(most).toBeLessThan(ARROW_NEAR_PX);
    });

    it('walking, it is still eased from frame to frame', () => {
        const m = mount();
        m.lookAt([60, 100], 8);
        m.drawArrow([60, 100]);
        const next = m.drawArrow([64, 100]);
        expect(apart(next, m.drawnAt([60, 100]))).toBeGreaterThan(10);
        expect(apart(next, m.drawnAt([64, 100]))).toBeGreaterThan(10);
    });
});

describe('MAP-650: a turn is drawn once a frame', () => {
    it('by the fingers: the moves of one frame together, the last of them', () => {
        const m = mount();
        m.lookAt([50, 110], 8);
        const before = m.drawnAt([50, 110]);
        act(() => fire(m.stage, 'touchstart', fingers(before, 0)));
        const drawn = m.timesDrawn();
        for (const deg of [5, 10, 15, 20])
            act(() => fire(m.stage, 'touchmove', fingers(before, deg)));
        expect(m.timesDrawn()).toBe(drawn);
        nextFrame();
        expect(m.timesDrawn()).toBe(drawn + 1);
        expect(m.view().angles3d.yawDeg).toBe(340);
        expect(apart(m.drawnAt([50, 110]), before)).toBeLessThan(NEAR_PX);
    });

    it('a place opened meanwhile is not turned by it', () => {
        const m = mount();
        m.lookAt([50, 110], 8);
        act(() => fire(m.stage, 'touchstart', fingers(MIDDLE, 0)));
        act(() => fire(m.stage, 'touchmove', fingers(MIDDLE, 20)));
        act(() => m.view().resetForNewPlace());
        nextFrame();
        expect(m.view().angles3d).toEqual({ yawDeg: 0, pitchDeg: 90 });
        expect(m.view().angles3dRef.current).toEqual({ yawDeg: 0, pitchDeg: 90 });
    });
});

describe('MAP-650: a tilted view that comes onto a flat map', () => {
    it('is laid flat about the middle of the page, turned as it was', () => {
        const m = mount(true);
        m.lookAt([50, 110], 8);
        act(() => m.view().turnTo({ yawDeg: 30, pitchDeg: 46 }));
        m.layFlat();
        expect(m.view().angles3d).toEqual({ yawDeg: 30, pitchDeg: 90 });
        expect(apart(m.drawnAt([50, 110]), MIDDLE)).toBeLessThan(NEAR_PX);
    });
});
