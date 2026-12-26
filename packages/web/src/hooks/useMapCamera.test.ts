import { describe, expect, it } from 'vitest';
import { clampPanTo, MapCamera } from './useMapCamera.js';

const geom = { stW: 400, stH: 300, vpW: 400, vpH: 300 };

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
        const tall = { stW: 400, stH: 300, vpW: 200, vpH: 300 };
        expect(clampPanTo(tall, 1.5, -999, -10)).toEqual({ panX: 50, panY: -10 });
    });
});

/* A 400×300 stage showing a 400×300 viewBox: one viewBox unit is one stage pixel at zoom 1. */
function camera(cam: Partial<MapCamera['camRef']['current']> = {}) {
    const stage = { clientWidth: 400, clientHeight: 300 };
    /* test double: the camera reads only the stage's size */
    const c = new MapCamera(
        { current: stage as HTMLDivElement },
        { current: null },
        () => undefined,
    );
    c.vbW = 400;
    c.vbH = 300;
    c.camRef.current = { zoom: 1, panX: 0, panY: 0, follow: false, ...cam };
    return c;
}

describe('MapCamera', () => {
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
