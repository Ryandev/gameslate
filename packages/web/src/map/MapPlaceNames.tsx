import type { GameState, MapLayer, PlaceName } from '@gameslate/sdk';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { visitedPlaceOf, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import { useSpoilers } from '../widgets/Spoilers.js';

/*
 * MAP-31: a layer's place names, drawn as text over the map: above the drawing, under the pins
 * and the player, never grouped and never tapped (taps go through to the map). Where each sits
 * is the label pass's job (map-labels.ts `arrangeMapLabels`), which marks its `data-spot`.
 */

/**
 * The names a spoiler level draws, the player's own area first so it is placed first. At
 * "Everything" every name; below it a name with an area waits for the player to reach it (no
 * "?": a name is what a place is, and the drawing already shows what's left), and one without
 * an area is drawn unless it names something unseen.
 */
export function placeNamesToDraw(
    names: readonly PlaceName[],
    scope: Pick<SpoilerScope, 'level' | 'visited' | 'namesUnseen'>,
    state: Pick<GameState, 'phase' | 'locationId'> | null,
): PlaceName[] {
    const here = visitedPlaceOf(state);
    const drawn =
        scope.level === 'all'
            ? [...names]
            : names.filter(n =>
                  n.area === undefined
                      ? !scope.namesUnseen(n.label)
                      : n.area === here || scope.visited.has(n.area),
              );
    const isHere = (n: PlaceName) => n.area !== undefined && n.area === here;
    return [...drawn.filter(isHere), ...drawn.filter(n => !isHere(n))];
}

const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`;

/** The layer's place names the game's spoiler level draws now. */
export function usePlaceNamesDrawn(layer: MapLayer, state: GameState | null): PlaceName[] {
    const { scope } = useSpoilers();
    return placeNamesToDraw(layer.placeNames ?? [], scope, state);
}

/** The shown layer's place names, as the game's spoiler level draws them. */
export function MapPlaceNames({ view, state }: { view: MapView3D; state: GameState | null }) {
    const names = usePlaceNamesDrawn(view.layer, state);
    return (
        <>
            {names.map((n, i) => {
                const p = projectWorldToMap3D(view, {
                    x: n.world[0],
                    y: n.world[1],
                    z: n.world[2],
                    headingDeg: 0,
                });
                return (
                    <div
                        key={`${i}-${n.label}`}
                        className="map-place-name"
                        style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
                    >
                        <span className="map-place-name-text">{n.label}</span>
                    </div>
                );
            })}
        </>
    );
}
