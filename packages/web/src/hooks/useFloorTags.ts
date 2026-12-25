import { useState } from 'react';
import { guardNotNull, layerHidesCells, type MapLayer } from '@gameslate/sdk';
import { directionByButtons, floorExitsToMark, type ToScreen } from '../nav/floorExits.js';
import { projectWorldToMap3D } from '../map/map-projection.js';
import type { FloorTags, ShowFloor } from '../map/MapFloorTags.js';
import type { MapPanelProps } from '../map/map-types.js';
import type { useMapLayer } from './useMapLayer.js';
import type { useMapRouting } from './useMapRouting.js';
import type { useMapView } from './useMapView.js';
import { useSpoilers } from '../widgets/Spoilers.js';

/* Tapping a floor tag centres the map at least this zoomed in, as a tap on the route banner does. */
export const FLOOR_TAG_FOCUS_ZOOM = 2.05;

/**
 * The tags that lead to another floor: the ways off the shown floor, as the level lets the player
 * see them and the switch allows (MAP-312 to MAP-314, MAP-316), and what tapping any tag does:
 * show its floor, centred on where it comes out (MAP-315).
 */
export function useFloorTags(
    p: Pick<MapPanelProps, 'mapConfig' | 'mapOptions'>,
    {
        layer,
        routing,
        v,
    }: {
        layer: ReturnType<typeof useMapLayer>;
        routing: ReturnType<typeof useMapRouting>;
        v: ReturnType<typeof useMapView>;
    },
): FloorTags {
    const { activeLayer, playerLayer } = layer;
    const { scope } = useSpoilers();
    const [said, onSay] = useState<string | null>(null);
    const order = p.mapConfig.layers.map(l => l.id);
    /* MAP-344: a link names no map cell yet, so at "Only what I've found" its tag could hang in a
     * room that is not drawn: where the shown floor holds rooms back, none is marked */
    const unknownCell = scope.level === 'found' && layerHidesCells(activeLayer, scope.level);
    /* where a way is on the screen at this zoom: tags that would overlap there are one (MAP-313);
     * a viewport not yet measured counts a viewBox unit as a pixel */
    const zoom = v.hudState.zoomPct / 100;
    const [vbW, vpW] = [v.view3d.vbW, v.camera.geomRef.current.vpW];
    const pxPerUnit = ((vpW > 0 ? vpW : vbW) * zoom) / vbW;
    const toScreen: ToScreen = ([x, y, z]) => {
        const uv = projectWorldToMap3D(v.view3d, { x, y, z, headingDeg: 0 });
        return [uv.u * pxPerUnit, uv.v * pxPerUnit];
    };
    const exits =
        p.mapOptions.showFloorExits === false || unknownCell
            ? []
            : floorExitsToMark({
                  nav: routing.nav,
                  layerId: activeLayer.id,
                  canPass: routing.canPass,
                  drawn: layer.floors.map((f: MapLayer) => f.id),
                  order,
                  toScreen,
                  routeChanges: routing.floorChanges,
              });
    /* back to following the player's floor when it's theirs */
    const onShowFloor = ({ floor, focus }: ShowFloor) => {
        const target = p.mapConfig.layers.find(l => l.id === floor);
        guardNotNull(target, `a floor tag names "${floor}", which the map doesn't have`);
        layer.setManualLayerId(floor === playerLayer.id ? null : floor);
        v.centerCameraOnWorld({ world: focus, layer: target }, FLOOR_TAG_FOCUS_ZOOM);
    };
    return {
        changes: routing.floorChanges.map(c => directionByButtons(c, order)),
        exits,
        onShowFloor,
        said,
        onSay,
    };
}
