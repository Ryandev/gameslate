import type { MapLandmark, MapLayer, MapTrail, PlacedActor } from '@mabelguide/sdk';
import { act, createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PartnerPins } from '../MapPartners.js';
import {
    drawRoute,
    drawWalkedTrail,
    updateMarker,
    updateWayfind,
    type AnimationEnv,
    type LoopState,
} from '../hooks/useMapAnimation.js';
import { useMapView } from '../hooks/useMapView.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { foughtBossPins } from './bossPins.js';
import { ElevationStems, nudgeHighlightFor, routeWaypointsFor } from './MapLayers.js';
import { FloorChangeTags } from './MapFloorTags.js';
import { MapPlaceNames } from './MapPlaceNames.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/* MAP-549 (#829): a place behind the camera of a camera floor is drawn, centred on and routed
 * nowhere: no caller puts NaN in a style, a line or a distance. */

const CAMERA: NonNullable<MapLayer['camera']> = [100, 0, 200, 0, 0, -100, 150, 0, 0, 0, 1, 0];
const base = oneLayerMap([]).layers[0];
if (!base) throw new Error('no layer');
const layer: MapLayer = {
    ...base,
    affine: [1, 0, 0, 0, 1, 0],
    camera: CAMERA,
    viewBox: [400, 300],
};
const view: MapView3D = {
    layer,
    vbW: 400,
    vbH: 300,
    angles: { yawDeg: 0, pitchDeg: 40 },
    pivotY: 0,
};
const BEHIND: [number, number, number] = [1, 1, -3];
const AHEAD: [number, number, number] = [10, 5, 20];

describe('MAP-549: nothing is drawn or measured at a place behind the camera', () => {
    it('a partner behind the camera is not drawn', () => {
        const r = render(
            <PartnerPins
                partners={[
                    { player: 2, x: BEHIND[0], y: BEHIND[1], z: BEHIND[2], headingDeg: 0 },
                    { player: 3, x: AHEAD[0], y: AHEAD[1], z: AHEAD[2], headingDeg: 0 },
                ]}
                view={view}
            />,
        );
        expect(r.container.innerHTML).not.toContain('NaN');
        expect(r.container.querySelectorAll('.partner-pin')).toHaveLength(1);
    });

    it('a place name behind the camera is not drawn', () => {
        const named: MapLayer = {
            ...layer,
            placeNames: [
                { label: 'Behind', world: BEHIND },
                { label: 'Ahead', world: AHEAD },
            ],
        };
        const r = render(
            underSpoilers(<MapPlaceNames view={{ ...view, layer: named }} />, scopeAt('all')),
        );
        expect(r.container.innerHTML).not.toContain('NaN');
        const names = [...r.container.querySelectorAll('.map-place-name')];
        expect(names.map(e => e.textContent)).toEqual(['Ahead']);
    });

    it('a stem is not drawn from a pin behind the camera', () => {
        const lm = (id: string, world: [number, number, number]): MapLandmark => pin(id, { world });
        const r = render(
            <svg>
                <ElevationStems landmarks={[lm('b', BEHIND), lm('a', AHEAD)]} view={view} />
            </svg>,
        );
        expect(r.container.innerHTML).not.toContain('NaN');
    });

    const stop = (world: [number, number, number], label = 'Stop') => ({ world, label });
    const trail = (nudgeOnly: boolean, ...wps: ReturnType<typeof stop>[]): MapTrail => ({
        label: 'r',
        nudgeOnly,
        waypoints: wps,
    });

    it('a route stop behind the camera is not numbered', () => {
        const got = routeWaypointsFor(trail(false, stop(BEHIND), stop(AHEAD)), view);
        expect(got).toHaveLength(1);
        expect(got.every(w => Number.isFinite(w.u) && Number.isFinite(w.v))).toBe(true);
    });

    it('a nudge target behind the camera has no highlight', () => {
        expect(nudgeHighlightFor(trail(true, stop(BEHIND)), view, [], false)).toBeNull();
    });

    it('a boss pin behind the camera has no fight and no NaN distance', () => {
        const boss = pin('boss', { world: BEHIND, category: 'bosses', label: 'Ogre' });
        const e: PlacedActor = {
            id: 'e1',
            label: 'Ogre',
            boss: true,
            x: AHEAD[0],
            y: AHEAD[1],
            z: AHEAD[2],
        };
        expect(foughtBossPins([boss], [e], view).size).toBe(0);
    });

    it('a floor tag behind the camera is not drawn', () => {
        const r = render(
            <FloorChangeTags
                changes={[
                    {
                        from: layer.id,
                        to: 'up',
                        direction: 'up',
                        at: BEHIND,
                        arrive: AHEAD,
                        needs: null,
                    },
                ]}
                exits={[]}
                layer={layer}
                layers={[layer]}
                view={view}
                onShowFloor={() => undefined}
                lit={null}
                visiting={false}
            />,
        );
        expect(r.container.innerHTML).not.toContain('NaN');
        expect(r.container.querySelectorAll('button')).toHaveLength(0);
    });
});

describe('MAP-549: the animation loop on a camera floor', () => {
    const SVG = 'http://www.w3.org/2000/svg';
    const env = (pos: [number, number, number], route?: MapTrail) => {
        const pinEl = document.createElement('div');
        const line = document.createElementNS(SVG, 'polyline');
        const casing = document.createElementNS(SVG, 'path');
        const path = document.createElementNS(SVG, 'path');
        const arrow = document.createElementNS(SVG, 'svg');
        const dist = document.createElement('span');
        const at = { x: pos[0], y: pos[1], z: pos[2], headingDeg: 0 };
        const fake = {
            layer,
            layers: [layer],
            vbW: 400,
            vbH: 300,
            showWalkedTrail: true,
            trail: route ?? null,
            unitsPerMeter: 20,
            positionRef: { current: at },
            trailRef: { current: [{ x: AHEAD[0], y: AHEAD[1], z: AHEAD[2], headingDeg: 0 }, at] },
            angles3dRef: { current: view.angles },
            pivotYRef: { current: 0 },
            camRef: { current: { zoom: 1, panX: 0, panY: 0 } },
            geomRef: { current: { stW: 400, stH: 300, vpW: 400, vpH: 300 } },
            stageElRef: { current: null },
            pinElRef: { current: pinEl },
            walkedLineRef: { current: line },
            aiRoutePathRef: { current: path },
            aiRouteCasingRef: { current: casing },
            wayfindArrowRef: { current: arrow },
            wayfindDistRef: { current: dist },
            clampPan: (_z: number, panX: number, panY: number) => ({ panX, panY }),
            applyCameraDom: () => undefined,
            nav: null,
            canPass: () => true,
            playerLayer: layer,
            onFloorChanges: () => undefined,
        };
        /* a test's own fake of the loop's environment: the loop reads only these members */
        return { env: fake as unknown as AnimationEnv, pinEl, line, path, arrow, dist };
    };
    const state = (): LoopState => ({
        smoothU: null,
        smoothV: null,
        lastTrailKey: '',
        planned: null,
        floorKey: null,
    });
    const to = (...wps: Array<[number, number, number]>): MapTrail => ({
        label: 'r',
        nudgeOnly: false,
        waypoints: wps.map(world => ({ world, label: 'Stop' })),
    });

    it('the player behind the camera is hidden, and the marker keeps its last place', () => {
        const a = env(BEHIND);
        const st = state();
        updateMarker(a.env, st, a.env.positionRef.current);
        expect(a.pinEl.style.opacity).toBe('0');
        expect(a.pinEl.style.left).not.toContain('NaN');
        expect(st.smoothU).toBeNull();
    });

    it('the walked trail leaves out the points behind the camera', () => {
        const a = env(BEHIND);
        drawWalkedTrail(a.env, state());
        const points = a.line.getAttribute('points') ?? '';
        expect(points).not.toContain('NaN');
        expect(points.split(' ')).toHaveLength(1);
    });

    it('the route line has no NaN, from a player or a stop behind the camera', () => {
        const a = env(BEHIND, to(AHEAD, [20, 5, 40]));
        drawRoute(a.env, a.env.positionRef.current, null);
        expect(a.path.getAttribute('d')).not.toContain('NaN');
        expect(a.path.getAttribute('d')).toMatch(/^M [\d.]+,[\d.]+ L /);
        const b = env(AHEAD, to(BEHIND, [20, 5, 40]));
        drawRoute(b.env, b.env.positionRef.current, null);
        expect(b.path.getAttribute('d')).not.toContain('NaN');
    });

    it('MAP-550: the arrow is not turned to NaN, and the distance is in the game units', () => {
        const route = to(BEHIND);
        const a = env(AHEAD, route);
        const flat = env(AHEAD, route);
        const { camera: _camera, ...noCamera } = layer;
        flat.env.layer = noCamera;
        updateWayfind(a.env, a.env.positionRef.current, null);
        updateWayfind(flat.env, flat.env.positionRef.current, null);
        expect(a.arrow.style.transform).not.toContain('NaN');
        expect(a.dist.textContent).toBe(flat.dist.textContent);
        expect(a.dist.textContent).not.toBe('');
    });

    it.each<[string, [number, number, number], string]>([
        ['metres', [210, 105, 25], '10m · ↑ Higher'],
        ['Here', [11, 5, 21], 'Here'],
    ])('MAP-550: %s on a camera floor are the same as without the camera', (_n, dest, text) => {
        const route = to(dest);
        const a = env(AHEAD, route);
        const flat = env(AHEAD, route);
        const { camera: _camera, ...noCamera } = layer;
        flat.env.layer = noCamera;
        updateWayfind(a.env, a.env.positionRef.current, null);
        updateWayfind(flat.env, flat.env.positionRef.current, null);
        expect(a.dist.textContent).toBe(flat.dist.textContent);
        expect(a.dist.textContent).toBe(text);
    });
});

describe('MAP-549: centring on a place behind the camera', () => {
    it('does not centre the camera on NaN', () => {
        const place = {
            ...oneLayerMap([]),
            viewBox: [400, 300] as [number, number],
            layers: [layer],
        };
        const centred = vi.fn();
        const out: { current?: ReturnType<typeof useMapView> } = {};
        const stage = createRef<HTMLDivElement>();
        const viewport = createRef<HTMLDivElement>();
        function Probe() {
            const v = useMapView({
                mapConfig: place,
                placeViewBox: [400, 300],
                mapOptions: props().mapOptions,
                playerHere: true,
                positionRef: { current: null },
                gameId: null,
                registryBaseUrl: '',
                activeLayer: layer,
                setManualLayerId: () => undefined,
                localAssetsRev: '',
                localImageExt: 'webp',
                stageElRef: stage,
                viewportElRef: viewport,
            });
            v.camera.centerOnMapPoint = centred;
            out.current = v;
            return null;
        }
        render(<Probe />);
        act(() => out.current?.centerCameraOnWorld({ layer, world: BEHIND }, 2));
        expect(centred).not.toHaveBeenCalled();
        act(() => out.current?.centerCameraOnWorld({ layer, world: AHEAD }, 2));
        expect(centred).toHaveBeenCalledTimes(1);
        const want = projectWorldToMap3D(view, { x: 10, y: 5, z: 20 });
        expect(centred).toHaveBeenCalledWith(want.u, want.v, 2, layer.id);
    });
});
