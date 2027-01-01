import type { MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { hitsNudgeHighlight } from './useMapPopovers.js';
import {
    baseLayerFor,
    baseLayerWithPlan,
    isTurnedOrTilted,
    type MapViewOptions,
} from './useMapView.js';
import { withModePicked, type MapModePicks } from '../map/map-mode.js';
import type { PlanKind } from '../map/plan-lines.js';
import { categoryShownFor } from '../map/pinVisibility.js';

/* The map panel's decisions that don't need a DOM, pinned while the panel is split up (#11). */

describe('hitsNudgeHighlight', () => {
    const square: Array<[number, number]> = [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
    ];
    const polygon = { kind: 'polygon' as const, pts: square };
    const zone = { kind: 'zone' as const, u: 100, v: 100 };
    it.each([
        ['inside the room polygon', { u: 5, v: 5 }, polygon, true],
        ['outside the room polygon', { u: 15, v: 5 }, polygon, false],
        ['within the zone radius', { u: 130, v: 100 }, zone, true],
        ['beyond the zone radius', { u: 160, v: 100 }, zone, false],
        ['with no highlight', { u: 0, v: 0 }, null, false],
    ])('a tap %s', (_name, at, highlight, expected) => {
        expect(hitsNudgeHighlight(at.u, at.v, highlight)).toBe(expected);
    });
});

describe('baseLayerFor', () => {
    const layer = { id: 'f1', svg: 'maps/f1.svg' } as MapLayer;
    const opts = (over: Partial<MapViewOptions>) =>
        ({
            activeLayer: layer,
            gameId: 'g',
            registryBaseUrl: '/registry',
            localAssetsRev: '7',
            localImageExt: 'png',
            mapOptions: {},
            ...over,
        }) as MapViewOptions;

    it('uses the local render, with the assets revision, when this floor has one', () => {
        const base = baseLayerFor(opts({ localMapLayers: new Set(['f1']) }));
        expect(base.renderedMapUrl).toBe('/local-assets/g/maps/f1.png?r=7');
        expect(base).toMatchObject({ hasTexturedView: true, showRendered3d: true });
    });

    it.each([
        ['two slashes', '//host/x.svg'],
        ['a slash and a backslash', '/\\host/x.svg'],
        ['https:', 'https://host/x.svg'],
        ['data:', 'data:image/svg+xml,<svg/>'],
        ['javascript:', 'javascript:alert(1)'],
        ['file:', 'file:///etc/hosts'],
    ])('MAP-645: a floor naming %s asks for no drawing from another origin', (_what, svg) => {
        const base = baseLayerFor(
            opts({ activeLayer: { ...layer, svg }, registryBaseUrl: '/registry' }),
        );
        expect(base.rawSvgUrl).toBe('/registry/no-such-floor.svg');
    });

    it("respects the player's choice of the plain map, and has no texture without local assets", () => {
        const plain = baseLayerFor(
            opts({
                localMeshes: new Set(['f1']),
                mapOptions: { mapMode: 'outline' } as never,
            }),
        );
        expect(plain).toMatchObject({ hasMeshLayer: true, showRendered3d: false });
        expect(baseLayerFor(opts({ gameId: null })).hasTexturedView).toBe(false);
    });

    it('MAP-218: a picture with no plan has Render alone, whatever was picked, and no switch', () => {
        const base = baseLayerFor(
            opts({ localMapLayers: new Set(['f1']), mapOptions: { mapMode: 'hybrid' } as never }),
            'absent',
        );
        expect(base).toMatchObject({ modes: ['render'], mode: 'render', showRendered3d: true });
    });

    it('MAP-243: while the plan loads the player’s mode and the button stay; only a plan known missing falls back to Render', () => {
        for (const mapMode of ['outline', 'hybrid'] as const) {
            const o = opts({ localMapLayers: new Set(['f1']), mapOptions: { mapMode } as never });
            expect(baseLayerFor(o, 'loading')).toMatchObject({
                modes: ['render', 'outline', 'hybrid'],
                mode: mapMode,
            });
            expect(baseLayerFor(o, 'absent')).toMatchObject({ modes: ['render'], mode: 'render' });
        }
    });

    it('MAP-243: the hook’s own wiring: a plan fetch not settled keeps the pick, a settled miss falls back', () => {
        const o = opts({
            localMapLayers: new Set(['f1']),
            mapOptions: { mapMode: 'hybrid' } as never,
        });
        const loading = baseLayerWithPlan(o, { plan: null, settled: false });
        expect(loading).toMatchObject({ mode: 'hybrid' });
        expect(loading.modes).toHaveLength(3);
        const missing = baseLayerWithPlan(o, { plan: null, settled: true });
        expect(missing).toMatchObject({ mode: 'render', modes: ['render'] });
    });

    it('MAP-211, MAP-212: a level with a picture has three modes and opens on Render; one without has none', () => {
        const both = baseLayerFor(opts({ localMapLayers: new Set(['f1']) }));
        expect(both).toMatchObject({ modes: ['render', 'outline', 'hybrid'], mode: 'render' });
        const hybrid = baseLayerFor(
            opts({
                localMapLayers: new Set(['f1']),
                mapOptions: { mapMode: 'hybrid' } as never,
            }),
        );
        expect(hybrid).toMatchObject({ mode: 'hybrid', showRendered3d: true });
        const plain = baseLayerFor(opts({ mapOptions: { mapMode: 'hybrid' } as never }));
        expect(plain).toMatchObject({ modes: [], mode: 'outline', showRendered3d: false });
    });
});

describe('MAP-591, MAP-592: a map that opens in Outline', () => {
    const at = (
        opensAs: 'outline' | undefined,
        mapOptions: MapModePicks,
        picture = true,
        plan?: PlanKind,
    ) =>
        baseLayerFor(
            {
                activeLayer: { id: 'f1', svg: 'maps/f1.svg', opensAs } as MapLayer,
                gameId: 'g',
                registryBaseUrl: '/registry',
                localImageExt: 'webp',
                localMapLayers: new Set(picture ? ['f1'] : []),
                mapOptions,
            } as unknown as MapViewOptions,
            plan,
        );

    it('MAP-588, MAP-591: opens in Outline when it has one, and in Render when its plan is one plain box', () => {
        for (const plan of ['loading', 'fills', 'lines'] as const)
            expect(at('outline', { mapMode: 'render' }, true, plan).mode).toBe('outline');
        for (const picks of [{}, { outlineFirstMode: 'outline' }] as const)
            expect(at('outline', picks, true, 'blank')).toMatchObject({
                mode: 'render',
                modes: ['render'],
                showRendered3d: true,
            });
    });

    it('MAP-591: opens in Outline though Render was picked elsewhere, with every mode to pick', () => {
        for (const mapMode of ['render', 'hybrid', undefined] as const)
            expect(at('outline', { mapMode })).toMatchObject({
                mode: 'outline',
                modes: ['render', 'outline', 'hybrid'],
                showRendered3d: false,
            });
        expect(at(undefined, { mapMode: 'hybrid' }).mode).toBe('hybrid');
        expect(at(undefined, {}).mode).toBe('render');
        expect(at('outline', {}, false)).toMatchObject({ mode: 'outline', modes: [] });
    });

    it('MAP-592: a pick on one kind of map holds there and leaves the other kind alone', () => {
        const start: MapModePicks = { mapMode: 'hybrid' };
        const there = withModePicked(start, 'render', 'outline');
        expect([at('outline', there).mode, at(undefined, there).mode]).toEqual([
            'render',
            'hybrid',
        ]);
        const elsewhere = withModePicked(there, 'outline', undefined);
        expect([at('outline', elsewhere).mode, at(undefined, elsewhere).mode]).toEqual([
            'render',
            'outline',
        ]);
    });
});

describe('MAP-32: a drawing the PC built carries the assets revision', () => {
    const layerAt = (svg: string) => ({ id: 'f1', svg }) as MapLayer;
    const opts = (svg: string, gameId: string | null) =>
        ({
            activeLayer: layerAt(svg),
            gameId,
            registryBaseUrl: '/registry',
            localAssetsRev: '7',
            localImageExt: 'png',
            mapOptions: {},
        }) as MapViewOptions;

    it.each<[string, string, string | null, string]>([
        ['built on the PC', '/local-assets/g/maps/f1.svg', 'g', '/local-assets/g/maps/f1.svg?r=7'],
        ["the registry's", 'maps/f1.svg', 'g', '/registry/maps/f1.svg'],
        ["another game's", '/local-assets/h/maps/f1.svg', 'g', '/local-assets/h/maps/f1.svg'],
        ['with no game', '/local-assets/g/maps/f1.svg', null, '/local-assets/g/maps/f1.svg'],
    ])('MAP-32: a drawing %s', (_, svg, gameId, url) => {
        expect(baseLayerFor(opts(svg, gameId)).rawSvgUrl).toBe(url);
    });
});

describe('isTurnedOrTilted', () => {
    it.each([
        [{ yawDeg: 0, pitchDeg: 90 }, false],
        [{ yawDeg: 360, pitchDeg: 90 }, false],
        [{ yawDeg: 15, pitchDeg: 90 }, true],
        [{ yawDeg: 0, pitchDeg: 60 }, true],
    ])('%o → %s', (angles, expected) => {
        expect(isTurnedOrTilted(angles)).toBe(expected);
    });
});

describe('categoryShownFor', () => {
    const categories = [
        { id: 'secrets', label: 'Secrets', shownByDefault: false },
        { id: 'keys', label: 'Keys', shownByDefault: true },
    ];
    it("uses the player's choice for this game, else the pack's default, else shown", () => {
        const shown = categoryShownFor({
            gameId: 'doom',
            pinCategories: categories,
            mapOptions: { pinCategories: { 'doom:keys': false } } as never,
        });
        expect(shown('keys')).toBe(false);
        expect(shown('secrets')).toBe(false);
        expect(shown('other')).toBe(true);
    });
});
