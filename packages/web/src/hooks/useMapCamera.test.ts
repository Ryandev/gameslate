import { describe, expect, it } from 'vitest';
import { clampPanTo, MapCamera } from './useMapCamera.js';

const geom = { stW: 400, stH: 300, vpW: 400, vpH: 300, barH: 0 };

describe('clampPanTo', () => {
    it('at zoom 1 the map fits the stage and is centred', () => {
        expect(clampPanTo(geom, 1, 50, -80)).toEqual({ panX: 0, panY: 0 });
    });
    it('zoomed in, the map can pan but never leaves a gap at an edge', () => {
        expect(clampPanTo(geom, 2, -100, -50)).toEqual({ panX: -100, panY: -50 });
        expect(clampPanTo(geom, 2, 30, 20)).toEqual({ panX: 0, panY: 0 });
        expect(clampPanTo(geom, 2, -900, -900)).toEqual({ panX: -400, panY: -300 });
    });
    it('a map narrower than the stage stays centred on that axis', () => {
        const tall = { ...geom, vpW: 200 };
        expect(clampPanTo(tall, 1.5, -999, -10)).toEqual({ panX: 50, panY: -10 });
    });

    it('MAP-522: a map pulled down does not jump as it is zoomed out to where it is whole', () => {
        const wide = { stW: 1280, stH: 480, vpW: 480, vpH: 480, barH: 76 };
        const tops = Array.from({ length: 41 }, (_, i) => 1.4 - i * 0.01).map(
            zoom => clampPanTo(wide, zoom, 0, 500).panY,
        );
        const steps = tops.slice(1).map((top, i) => Math.abs(top - (tops[i] ?? NaN)));
        expect(tops[0]).toBe(88);
        expect(tops.at(-1)).toBeCloseTo(0);
        expect(Math.max(...steps)).toBeLessThan(6);
        expect(clampPanTo(wide, 1.021, 0, 500).panY).toBeLessThan(1);
        expect(clampPanTo(wide, 1.019, 0, 500).panY).toBe(0);
    });

    /* a top bar 80 px deep: the map's top edge comes down to 12 px under it */
    const flat = { ...geom, vpH: 100 };
    it.each([
        {
            what: 'zoomed in, the top edge is pulled clear of the bar',
            g: geom,
            panY: 500,
            want: 92,
        },
        {
            what: 'zoomed in, its foot stays at the foot of the stage',
            g: geom,
            panY: -900,
            want: -300,
        },
        { what: 'the whole map stays in the middle', g: geom, zoom: 1, panY: 500, want: 0 },
        { what: 'a flat map under the bar is pulled clear of it', g: flat, panY: 500, want: 92 },
        { what: 'and no higher than the middle', g: flat, panY: -500, want: 50 },
        {
            what: 'a flat map clear of the bar stays',
            g: { ...flat, vpH: 50 },
            panY: 500,
            want: 100,
        },
        { what: 'the room comes with the zoom', g: geom, zoom: 1.11, panY: 500, want: 46 },
    ])('MAP-522: $what', ({ g, zoom = 2, panY, want }) => {
        expect(clampPanTo({ ...g, barH: 80 }, zoom, 0, panY).panY).toBeCloseTo(want);
    });
});

/* A 400×300 stage showing a 400×300 viewBox: one viewBox unit is one stage pixel at zoom 1. */
function camera(
    cam: Partial<MapCamera['camRef']['current']> = {},
    bar: { offsetTop: number; offsetHeight: number } | null = null,
) {
    const stage = { clientWidth: 400, clientHeight: 300, querySelector: () => bar };
    /* test double: the camera reads only the stage's size and its top bar's */
    const c = new MapCamera(
        { current: stage as unknown as HTMLDivElement },
        { current: null },
        () => undefined,
    );
    c.vbW = 400;
    c.vbH = 300;
    c.camRef.current = { zoom: 1, panX: 0, panY: 0, follow: false, ...cam };
    return c;
}

describe('MapCamera', () => {
    it("MAP-522: a point at the map's top edge is centred clear of the stage's own top bar", () => {
        const c = camera({}, { offsetTop: 14, offsetHeight: 66 });
        c.centerOnMapPoint(200, 0, 2);
        expect(c.camRef.current.panY).toBe(92);
    });

    it('centres on a map point, zooming in to the minimum and ending follow', () => {
        const c = camera({ follow: true });
        c.centerOnMapPoint(300, 200, 2);
        expect(c.camRef.current).toEqual({ zoom: 2, panX: -400, panY: -250, follow: false });
    });

    it('keeps a deeper zoom when centring', () => {
        const c = camera({ zoom: 3 });
        c.centerOnMapPoint(200, 150, 2);
        expect(c.camRef.current.zoom).toBe(3);
    });

    it('reports the map point at the stage centre', () => {
        expect(camera({ zoom: 2, panX: -400, panY: -250 }).stageCenterPoint()).toEqual({
            u: 300,
            v: 200,
        });
    });

    it('MAP-334: centres at exactly the zoom given, even a lower one, and ends follow', () => {
        const c = camera({ zoom: 3, follow: true });
        c.centerOnMapPointAtZoom(300, 200, 2);
        expect(c.camRef.current).toEqual({ zoom: 2, panX: -400, panY: -250, follow: false });
    });

    it('MAP-334: the zoom given stays within what the map can zoom', () => {
        const c = camera({ zoom: 3 });
        c.centerOnMapPointAtZoom(200, 150, 0.4);
        expect(c.camRef.current.zoom).toBe(1);
        c.centerOnMapPointAtZoom(200, 150, 40);
        expect(c.camRef.current.zoom).toBe(6);
    });

    it('MAP-315: says whether a point is on the screen, a margin in from its edges', () => {
        const c = camera({ zoom: 3 });
        c.centerOnMapPointAtZoom(300, 200, 2);
        expect(c.isMapPointOnScreen(300, 200, 0)).toBe(true);
        expect(c.isMapPointOnScreen(0, 0, 0)).toBe(false);
        expect(c.isMapPointOnScreen(300, 200, 1e6)).toBe(false);
    });

    it('zooms out to the whole map unless following the player', () => {
        const free = camera({ zoom: 3, panX: -100, panY: -50 });
        free.zoomOutUnlessFollowing();
        expect(free.camRef.current).toEqual({ zoom: 1, panX: 0, panY: 0, follow: false });
        const following = camera({ zoom: 3, panX: -100, panY: -50, follow: true });
        following.zoomOutUnlessFollowing();
        expect(following.camRef.current.zoom).toBe(3);
    });
});
