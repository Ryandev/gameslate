import type {
    GameManifest,
    LocationMapConfig,
    MapLandmark,
    MapLayer,
    SharedLayer,
} from '../registry-schema.js';
import type { NextGoal } from './goal-pins.js';

/*
 * A game of many places can have one Whole map of its world (MAP-490 to MAP-498, #794): a pin that
 * opens a place's own map, floors the game declares once for its places, a floor's own canvas
 * shape, and Next marked on the pin of its place. Each is optional; a game that uses none is read
 * and drawn as before.
 */

/** The place a pin's card offers "Open map" for, or `null`: the pin names a place, the plugin has
 * a map for it (`hasMap`), and the level names the pin (`named`; a held-back "?" has no button). */
export function placeToOpen(
    pin: { opensPlace?: string | undefined },
    hasMap: (placeId: string) => boolean,
    named: boolean,
): string | null {
    const place = pin.opensPlace;
    return named && place !== undefined && hasMap(place) ? place : null;
}

/**
 * Whether Next marks `pin`: it opens the place Next's step is in, and that place is reached or the
 * level allows it (`reached`). The caller passes `null` whenever Next shows nothing (MAP-425), so a
 * held-back goal's place is never marked.
 */
export function placePinMarked(
    pin: Stands,
    next: NextGoal | null | undefined,
    reached: (placeId: string) => boolean,
): boolean {
    const at = next?.locationId;
    if (at === undefined || !pinStandsOn(pin, at)) return false;
    return reached(at) && (pin.opensPlace === undefined || reached(pin.opensPlace));
}

/** A floor's canvas shape: its own `viewBox`, else its place's. */
export function layerViewBox(
    map: Pick<LocationMapConfig, 'viewBox'>,
    layer: { viewBox?: readonly [number, number] | undefined },
): readonly [number, number] {
    return layer.viewBox ?? map.viewBox;
}

type Stands = { opensPlace?: string | undefined; standsFor?: readonly string[] | undefined };

/** Whether the pin is the one for `placeId`: the place it opens, or one it stands for (MAP-504). */
export function pinStandsOn(pin: Stands, placeId: string): boolean {
    return pin.opensPlace === placeId || (pin.standsFor?.includes(placeId) ?? false);
}

type Placed = Pick<GameManifest, 'locations' | 'sharedLayers'>;

const offeredIn = (shared: { places?: readonly string[] | undefined }, placeId: string) =>
    shared.places === undefined || shared.places.includes(placeId);

/** A place's floors as the Map offers them: its own, then the shared ones offered in it, in the
 * order declared. A place with no map has none. */
export function placeLayers(manifest: Placed, placeId: string): MapLayer[] {
    const own = manifest.locations[placeId]?.map?.layers;
    if (own === undefined) return [];
    const shared = (manifest.sharedLayers ?? []).filter(l => offeredIn(l, placeId));
    return [...own, ...shared.map(({ places: _places, ...layer }) => layer)];
}

/* the floor ids a place shows: its own and the shared floors offered in it */
const floorIdsOf = (manifest: Placed, placeId: string): Set<string> =>
    new Set(placeLayers(manifest, placeId).map(l => l.id));

/* what is wrong with the floor a pin's `opensFloor` names (MAP-638): it is looked for in the place
 * the pin opens, or with none in every place the pin's floor is drawn in (`drawnIn`) */
const opensFloorProblems = (
    lm: MapLandmark,
    where: string,
    manifest: Placed,
    drawnIn: readonly string[],
): string[] => {
    const floor = lm.opensFloor;
    if (floor === undefined) return [];
    const places = lm.opensPlace === undefined ? drawnIn : [lm.opensPlace];
    return places
        .filter(id => Object.hasOwn(manifest.locations, id) && !floorIdsOf(manifest, id).has(floor))
        .map(
            id =>
                `${where}, pin "${lm.id}" opens floor "${floor}", which place ${id} does not have`,
        );
};

const opensProblems = (
    layer: MapLayer,
    where: string,
    known: (id: string) => boolean,
    floorProblems: (lm: MapLandmark) => string[],
) => {
    const problems: string[] = [];
    const namedBy = new Map<string, number>();
    for (const lm of layer.landmarks) {
        for (const problem of floorProblems(lm)) problems.push(problem);
        const places = new Set([
            ...(lm.opensPlace ? [lm.opensPlace] : []),
            ...(lm.standsFor ?? []),
        ]);
        if (lm.opensPlace !== undefined && !known(lm.opensPlace))
            problems.push(
                `${where}, pin "${lm.id}" opens "${lm.opensPlace}", which is no place of the game`,
            );
        for (const id of lm.standsFor ?? [])
            if (!known(id))
                problems.push(
                    `${where}, pin "${lm.id}" stands for "${id}", which is no place of the game`,
                );
        for (const id of places) namedBy.set(id, (namedBy.get(id) ?? 0) + 1);
    }
    for (const [id, n] of namedBy)
        if (n > 1) problems.push(`${where}: place "${id}" is named by two pins of one floor`);
    return problems;
};

/* what is wrong with one shared floor, given the ones before it */
function sharedProblems(manifest: Placed, layer: SharedLayer, before: readonly SharedLayer[]) {
    const problems: string[] = [];
    if (before.some(l => l.id === layer.id))
        problems.push(`shared floor ${layer.id} is declared twice`);
    if (layer.places?.length === 0)
        problems.push(
            `shared floor ${layer.id} lists no places: leave places out to offer it in every place`,
        );
    for (const place of layer.places ?? []) {
        if (!Object.hasOwn(manifest.locations, place))
            problems.push(
                `shared floor ${layer.id} is offered in "${place}", which is no place of the game`,
            );
    }
    for (const [placeId, loc] of Object.entries(manifest.locations)) {
        const clash = loc.map?.layers.some(l => l.id === layer.id) && offeredIn(layer, placeId);
        if (clash)
            problems.push(
                `shared floor ${layer.id} has the id of a floor of place ${placeId}, where it is offered`,
            );
    }
    return problems;
}

/** One plain-words problem per way the game's place links and shared floors cannot work. */
export function placeLinkProblems(manifest: Placed): string[] {
    const known = (id: string) => Object.hasOwn(manifest.locations, id);
    const shared = manifest.sharedLayers ?? [];
    return [
        ...Object.entries(manifest.locations).flatMap(([placeId, loc]) =>
            (loc.map?.layers ?? []).flatMap(l =>
                opensProblems(l, `place ${placeId}, floor ${l.id}`, known, lm =>
                    opensFloorProblems(lm, `place ${placeId}, floor ${l.id}`, manifest, [placeId]),
                ),
            ),
        ),
        ...shared.flatMap((l, i) => [
            ...opensProblems(l, `shared floor ${l.id}`, known, lm =>
                opensFloorProblems(
                    lm,
                    `shared floor ${l.id}`,
                    manifest,
                    Object.keys(manifest.locations).filter(
                        id => manifest.locations[id]?.map !== undefined && offeredIn(l, id),
                    ),
                ),
            ),
            ...sharedProblems(manifest, l, shared.slice(0, i)),
        ]),
    ];
}
