import { describe, expect, it, vi } from 'vitest';
import { DRAG_PAST_SHARE, EDGE_PX } from './mapRoom.js';
import { updateMarker, type AnimationEnv, type LoopState } from './useMapAnimation.js';
import { MapCamera } from './useMapCamera.js';

/* A 424×324 stage with no bars showing a 400×300 viewBox: one viewBox unit is one stage pixel at
 * zoom 1, and the whole map has 12 px round it. */
function camera(
    cam: { zoom?: number; follow?: boolean } = {},
    bars: { top: number; foot: number } = { top: 0, foot: 0 },
) {
    const box = (offsetTop: number, offsetHeight: number) => ({
        offsetTop,
        offsetHeight,
        querySelector: () => null,
        /* a button the whole width: the map opens between the bars */
        querySelectorAll: () => [
            { offsetTop: 0, offsetHeight, offsetWidth: offsetHeight && 424, closest: () => null },
        ],
    });
    const stage = {
        clientWidth: 424,
        clientHeight: 324,
        querySelector: (s: string) =>
            s === '.map-bar-top' ? box(0, bars.top) : box(324 - bars.foot, bars.foot),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 424, height: 324 }),
    };
    /* test double: the camera reads only the stage's size and its bars' */
    const c = new MapCamera(
        { current: stage as unknown as HTMLDivElement },
        { current: null },
        () => undefined,
    );
    c.vbW = 400;
    c.vbH = 300;
    c.recomputeStageGeometry();
    if (cam.zoom) c.centerOnMapPointAtZoom(200, 150, cam.zoom);
    c.camRef.current.follow = cam.follow ?? false;
    return { c, stage, bars };
}

const WHOLE = { zoom: 1, panX: 12, panY: 12, follow: false };
/** The viewBox point at the middle of the room between the bars. */
const inTheMiddle = (c: MapCamera) => {
    const { zoom, panX, panY } = c.camRef.current;
    const { stW, stH, vpW, vpH, headH, toolsH } = c.geomRef.current;
    const y = headH + (stH - headH - toolsH) / 2;
    return [((stW / 2 - panX) / (vpW * zoom)) * 400, ((y - panY) / (vpH * zoom)) * 300];
};

describe('MapCamera', () => {
    it('MAP-583: the map opens whole, in the middle of its room', () => {
        expect(camera().c.camRef.current).toEqual(WHOLE);
    });

    it("MAP-542: a point at the map's top edge is centred, or as near as the drag's limit", () => {
        const { c } = camera({}, { top: 80, foot: 0 });
        c.centerOnMapPoint(200, 0, 2);
        expect(c.camRef.current.panY).toBeCloseTo(80 + EDGE_PX + 324 * DRAG_PAST_SHARE);
    });

    it('MAP-583: a bar that takes more of the stage keeps what was in the middle there', () => {
        const { c, bars } = camera({}, { top: 40, foot: 30 });
        c.centerOnMapPointAtZoom(250, 180, 3);
        const before = inTheMiddle(c);
        bars.top = 76;
        c.recomputeStageGeometry();
        expect(c.geomRef.current.headH).toBe(76);
        const after = inTheMiddle(c);
        expect(after[0]).toBeCloseTo(before[0] ?? NaN);
        expect(after[1]).toBeCloseTo(before[1] ?? NaN);
    });

    it('MAP-583: turning the screen keeps what was in the middle there, and a whole map whole', () => {
        const { c, stage } = camera();
        Object.assign(stage, { clientWidth: 324, clientHeight: 624 });
        c.recomputeStageGeometry();
        expect(c.camRef.current).toEqual({ zoom: 1, panX: 12, panY: 199.5, follow: false });
        c.centerOnMapPointAtZoom(300, 100, 3);
        const before = inTheMiddle(c);
        Object.assign(stage, { clientWidth: 624, clientHeight: 324 });
        c.recomputeStageGeometry();
        const after = inTheMiddle(c);
        expect(after[0]).toBeCloseTo(before[0] ?? NaN);
        expect(after[1]).toBeCloseTo(before[1] ?? NaN);
    });

    it('MAP-583: zoomed in and out about one spot, the spot stays under the pointer', () => {
        const { c } = camera();
        for (const zoom of [1.2, 2, 3, 2, 1.5]) {
            c.zoomAroundPoint(zoom, 300, 200);
            const { panX, panY } = c.camRef.current;
            expect((300 - panX) / zoom).toBeCloseTo(288);
            expect((200 - panY) / zoom).toBeCloseTo(188);
        }
    });

    it('MAP-583: zoomed all the way out, a map that was dragged away is whole and in the middle', () => {
        const { c } = camera({ zoom: 2 });
        Object.assign(c.camRef.current, c.clampPan(2, 1e6, 1e6));
        c.zoomAroundPoint(1.1, 400, 300);
        c.zoomAroundPoint(1, 400, 300);
        const { zoom, panX, panY } = c.camRef.current;
        expect(zoom).toBe(1);
        expect(panX).toBeCloseTo(12);
        expect(panY).toBeCloseTo(12);
    });

    it('MAP-583: Reset view puts a map dragged at the opening zoom back in the middle', () => {
        const { c } = camera();
        Object.assign(c.camRef.current, c.clampPan(1, 1e6, 1e6));
        expect(c.camRef.current.panX).toBeGreaterThan(50);
        c.resetView();
        expect(c.camRef.current).toEqual(WHOLE);
    });

    it('centres on a map point, zooming in to the minimum and ending follow', () => {
        const { c } = camera({ follow: true });
        c.centerOnMapPoint(300, 200, 2);
        /* the stage's middle, 212 by 162, less the point's own place at twice the size */
        expect(c.camRef.current).toEqual({ zoom: 2, panX: -388, panY: -238, follow: false });
    });

    it('keeps a deeper zoom when centring', () => {
        const { c } = camera({ zoom: 3 });
        c.centerOnMapPoint(200, 150, 2);
        expect(c.camRef.current.zoom).toBe(3);
    });

    it('reports the map point at the stage centre', () => {
        const { c } = camera();
        Object.assign(c.camRef.current, { zoom: 2, panX: -388, panY: -238 });
        expect(c.stageCenterPoint()).toEqual({ u: 300, v: 200 });
    });

    it('MAP-334: centres at exactly the zoom given, even a lower one, and ends follow', () => {
        const { c } = camera({ zoom: 3, follow: true });
        c.centerOnMapPointAtZoom(300, 200, 2);
        expect(c.camRef.current).toEqual({ zoom: 2, panX: -388, panY: -238, follow: false });
    });

    it('MAP-334: the zoom given stays within what the map can zoom', () => {
        const { c } = camera({ zoom: 3 });
        c.centerOnMapPointAtZoom(200, 150, 0.4);
        expect(c.camRef.current.zoom).toBe(1);
        c.centerOnMapPointAtZoom(200, 150, 40);
        expect(c.camRef.current.zoom).toBe(6);
    });

    it('MAP-315: says whether a point is on the screen, a margin in from its edges', () => {
        const { c } = camera({ zoom: 3 });
        c.centerOnMapPointAtZoom(300, 200, 2);
        expect(c.isMapPointOnScreen(300, 200, 0)).toBe(true);
        expect(c.isMapPointOnScreen(0, 0, 0)).toBe(false);
        expect(c.isMapPointOnScreen(300, 200, 1e6)).toBe(false);
    });

    it.each([
        { where: 'well inside the map', at: [250, 180], toPlayer: [212, 162] },
        /* 200 px past the room is further than a drag goes: as near as its limit */
        { where: "at the map's corner", at: [0, 0], toPlayer: [12 + 63.6, 12 + 48.6] },
    ])('MAP-583: Follow brings the player to the middle, $where', ({ at, toPlayer }) => {
        const { c, stage } = camera({ zoom: 3, follow: true });
        const env = {
            layer: { id: 'l0', name: 'Floor', affine: [1, 0, 0, 0, 1, 0], viewBox: [400, 300] },
            vbW: 400,
            vbH: 300,
            angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
            pivotYRef: { current: 0 },
            camRef: c.camRef,
            geomRef: c.geomRef,
            stageElRef: { current: stage },
            pinElRef: { current: { style: {} } },
            clampPan: c.clampPan,
            applyCameraDom: () => undefined,
        } as unknown as AnimationEnv;
        const [x = 0, z = 0] = at;
        const st = { smoothU: null, smoothV: null } as unknown as LoopState;
        for (let i = 0; i < 400; i++) updateMarker(env, st, { x, y: 0, z, headingDeg: 0 });
        const { zoom, panX, panY } = c.camRef.current;
        expect(panX + x * zoom).toBeCloseTo(toPlayer[0] ?? NaN);
        expect(panY + z * zoom).toBeCloseTo(toPlayer[1] ?? NaN);
    });

    it('zooms out to the whole map unless following the player', () => {
        const { c: free } = camera({ zoom: 3 });
        free.zoomOutUnlessFollowing();
        expect(free.camRef.current).toEqual(WHOLE);
        const { c: following } = camera({ zoom: 3, follow: true });
        following.zoomOutUnlessFollowing();
        expect(following.camRef.current.zoom).toBe(3);
    });

    it('MAP-43: a tap on a turned map leaves it turned, all the way round', () => {
        const { c } = camera();
        const flat = vi.fn();
        c.onResetAngles = flat;
        const zooms = [1, 2, 3].map(() => {
            c.cycleZoom();
            return c.camRef.current.zoom;
        });
        expect(zooms).toEqual([2.15, 4.3, 1]);
        expect(flat).not.toHaveBeenCalled();
        expect(c.camRef.current).toEqual(WHOLE);
    });

    it('MAP-43: followed, a tap zooms about the player; dragged away, about the middle', () => {
        const { c } = camera({ zoom: 2.15, follow: true });
        c.playerPoint = () => ({ u: 260, v: 100 });
        c.cycleZoom();
        expect(inTheMiddle(c)[0]).toBeCloseTo(260);
        expect(inTheMiddle(c)[1]).toBeCloseTo(100);
        expect(c.camRef.current.follow).toBe(true);
        const free = camera({ zoom: 2.15 }).c;
        free.playerPoint = () => ({ u: 260, v: 100 });
        free.cycleZoom();
        expect(inTheMiddle(free)[0]).toBeCloseTo(200);
        expect(free.camRef.current.follow).toBe(false);
    });
});

describe('MAP-43, MAP-633: what a floor opens at', () => {
    /** A floor of these units with its rooms 16 across, read, and the player in its middle. */
    const openedOn = ([vbW, vbH]: [number, number], [width, height]: [number, number]) => {
        const { c, stage } = camera({}, { top: 110, foot: 80 });
        Object.assign(stage, { clientWidth: width, clientHeight: height });
        Object.assign(c, { vbW, vbH, ordinaryRoom: 16, drawingRead: true });
        c.playerPoint = () => ({ u: vbW / 2, v: vbH / 2 });
        c.openFloor();
        return c.screenView().cssPixelsPerUnit * 16;
    };

    it('a phone on its side shows a room as large whatever the floor’s shape, and large enough to read', () => {
        const wide = openedOn([1600, 200], [844, 390]);
        expect(wide).toBeGreaterThan(40);
        expect(openedOn([400, 1600], [844, 390])).toBeCloseTo(wide);
        expect(openedOn([1600, 200], [390, 844])).toBeCloseTo(wide);
    });

    it('a followed view closer than the next floor goes opens as that floor does, a page’s change first or not', () => {
        for (const sizeFirst of [false, true]) {
            const { c } = camera();
            const floor = (id: string, ordinaryRoom: number) =>
                Object.assign(c, { floor: id, ordinaryRoom, drawingRead: true });
            c.playerPoint = () => ({ u: 200, v: 150 });
            floor('small rooms', 4);
            c.keepWithinFloor();
            c.openFloor();
            /* their own zoom, followed by their own press */
            c.toggleFollow();
            c.zoomByHand(15);
            c.toggleFollow();
            expect([c.camRef.current.zoom, c.camRef.current.follow]).toEqual([15, true]);
            floor('large rooms', 200);
            if (sizeFirst) c.resize();
            c.keepWithinFloor();
            c.openFloor();
            expect([c.camRef.current.zoom, c.camRef.current.follow]).toEqual([2.15, true]);
        }
    });
});
