import { useEffect, useState } from 'react';
import { cellViewFor, guardNotNull, layerHoldsCellsBack, type MapLayer } from '@mabelguide/sdk';
import { pinnedWays } from '../map/pinnedWays.js';
import {
    directionByHeights,
    floorExitsToMark,
    type PinnedWay,
    type ToScreen,
} from '../nav/floorExits.js';
import { pairedEnd, type Way } from '../nav/floorPair.js';
import type { RoutePoint } from '../nav/navMap.js';
import { floorTransitionIn } from '../map/floorTransition.js';
import { findProjectWorldToMap3D } from '../map/map-projection.js';
import type { FloorTags, ShowFloor } from '../map/MapFloorTags.js';
import type { MapPanelProps } from '../map/map-types.js';
import type { useMapLayer } from './useMapLayer.js';
import type { useMapRouting } from './useMapRouting.js';
import type { useMapView } from './useMapView.js';
import { useSpoilers } from '../widgets/Spoilers.js';

/* Tapping a floor tag centres the map at least this zoomed in, as a tap on the route banner does. */
export const FLOOR_TAG_FOCUS_ZOOM = 2.05;

/* How long the far end of the way just taken stays lit (MAP-451). */
export const LIT_END_MS = 1500;

/** The far end of the way just taken: lit for `LIT_END_MS`, and gone at once when a floor other
 * than the one it is on is shown (MAP-451), whatever shows it. */
function useLitEnd(shown: string) {
    const [lit, setLit] = useState<{ floor: string; back: string; at: RoutePoint } | null>(null);
    useEffect(() => {
        if (!lit) return undefined;
        const t = setTimeout(() => setLit(null), LIT_END_MS);
        return () => clearTimeout(t);
    }, [lit]);
    useEffect(() => setLit(now => (now && now.floor !== shown ? null : now)), [shown]);
    return [lit, setLit] as const;
}

/** Where a way is on the screen at this zoom: tags that would overlap there are one (MAP-313); a
 * viewport not yet measured counts a viewBox unit as a pixel. */
function useToScreen(v: ReturnType<typeof useMapView>): ToScreen {
    const zoom = v.hudState.zoomPct / 100;
    const [vbW, vpW] = [v.view3d.vbW, v.camera.geomRef.current.vpW];
    const pxPerUnit = ((vpW > 0 ? vpW : vbW) * zoom) / vbW;
    return ([x, y, z]) => {
        const uv = findProjectWorldToMap3D(v.view3d, { x, y, z, headingDeg: 0 });
        /* behind the camera a way isn't drawn (MAP-549), so it is nowhere near another: far off */
        return uv ? [uv.u * pxPerUnit, uv.v * pxPerUnit] : [Infinity, Infinity];
    };
}

/**
 * The tags that lead to another floor: the ways off the shown floor, as the level lets the player
 * see them and the switch allows (MAP-312 to MAP-314, MAP-316), and what tapping any tag does:
 * show its floor, the view kept where the floors fade into each other and else centred on where it
 * comes out (MAP-315).
 */
export function useFloorTags(
    p: Pick<
        MapPanelProps,
        'gameState' | 'mapConfig' | 'mapOptions' | 'placeViewBox' | 'viewing' | 'locationId'
    >,
    {
        layer,
        routing,
        v,
        pins,
    }: {
        /** the pins drawn on the shown floor: one that marks a way has no tag of its own (MAP-643) */
        pins: Parameters<typeof pinnedWays>[0];
        layer: ReturnType<typeof useMapLayer>;
        routing: ReturnType<typeof useMapRouting>;
        v: ReturnType<typeof useMapView>;
    },
): FloorTags {
    const { activeLayer, playerLayer } = layer;
    const { scope } = useSpoilers();
    /* MAP-350, MAP-370: a link that names no map cell is held back where the shown floor holds
     * rooms back at "Only what I've found"; one that names its cell follows that cell alone */
    const cellsHeld = scope.level === 'found' && layerHoldsCellsBack(activeLayer, scope.level);
    const toScreen = useToScreen(v);
    /* the ways off a floor the level lets the player see (the shown floor's, or the one tapped) */
    const exitsOn = (on: MapLayer, held: boolean, marked: readonly PinnedWay[] = []) =>
        p.mapOptions.showFloorExits === false
            ? []
            : floorExitsToMark({
                  nav: routing.nav,
                  layerId: on.id,
                  canPass: routing.canPass,
                  drawn: layer.floors.map((f: MapLayer) => f.id),
                  layers: p.mapConfig.layers,
                  toScreen,
                  routeChanges: routing.floorChanges,
                  cellView: cellViewFor(on, p.gameState, scope.level),
                  cellsHeld: held,
                  pinned: marked,
              });
    const exits = exitsOn(activeLayer, cellsHeld, pinnedWays(pins, p.locationId));
    /* MAP-450: the way you came through lights up on the floor it leads to, for a moment */
    const [lit, setLit] = useLitEnd(activeLayer.id);
    const waysBackOn = (target: MapLayer): Way[] => [
        ...exitsOn(target, scope.level === 'found' && layerHoldsCellsBack(target, scope.level)).map(
            e => ({ to: e.to, points: e.members ?? [e.at] }),
        ),
        ...routing.floorChanges.flatMap((c): Way[] => [
            ...(c.from === target.id ? [{ to: c.to, points: [c.at] }] : []),
            ...(c.to === target.id ? [{ to: c.from, points: [c.arrive] }] : []),
        ]),
    ];
    /* back to following the player's floor when it's theirs */
    const onShowFloor = ({ floor, focus }: ShowFloor) => {
        const target = p.mapConfig.layers.find(l => l.id === floor);
        guardNotNull(target, `a floor tag names "${floor}", which the map doesn't have`);
        layer.setManualLayerId(floor === playerLayer.id ? null : floor);
        const end = pairedEnd(
            { from: activeLayer.id, to: floor, arrive: focus },
            waysBackOn(target),
        );
        setLit(end ? { floor, back: activeLayer.id, at: end } : null);
        /* MAP-315: floors that fade into each other keep the view; the way's far end is moved to
         * only when it is off the screen, once the fade is over */
        const transition =
            floor === activeLayer.id || v.isTiltedOrRotated
                ? 'apart'
                : floorTransitionIn(
                      { viewBox: p.placeViewBox ?? p.mapConfig.viewBox },
                      activeLayer,
                      target,
                  ).kind;
        if (transition === 'apart') {
            v.centerCameraOnWorld({ world: focus, layer: target }, FLOOR_TAG_FOCUS_ZOOM);
            return;
        }
        v.camera.arrival = { layerId: floor, x: focus[0], z: focus[2] };
    };
    return {
        changes: routing.floorChanges.map(c => directionByHeights(c, p.mapConfig.layers)),
        exits,
        onShowFloor,
        visiting: p.viewing !== undefined,
        lit: lit && lit.floor === activeLayer.id ? { at: lit.at, to: lit.back } : null,
    };
}
