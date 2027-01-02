import {
    evaluate,
    findPinRevealWhen,
    isPinHidden,
    type GameManifest,
    type GameState,
    type MapLandmark,
    type PinRule,
} from '@mabelguide/sdk';
import { exitPlaceOf } from './exitTap.js';

/*
 * The way from the player to a place, as the exits of the game's own maps join them (MAP-658): the
 * places of the shortest chain. It says which maps lead there, not how each is walked.
 */

/** The exits of each place that name another one. */
type ExitsByPlace = ReadonlyMap<string, readonly MapLandmark[]>;

/* the scope is made anew with every state the PC sends; the exits change only with the manifest */
const exitsOfManifest = new WeakMap<GameManifest, ExitsByPlace>();

function exitsByPlace(manifest: GameManifest): ExitsByPlace {
    const known = exitsOfManifest.get(manifest);
    if (known) return known;
    const exits = new Map(
        Object.entries(manifest.locations).map(([placeId, location]) => [
            placeId,
            (location.map?.layers ?? [])
                .flatMap(layer => layer.landmarks)
                .filter(pin => ![undefined, placeId].includes(exitPlaceOf(pin))),
        ]),
    );
    exitsOfManifest.set(manifest, exits);
    return exits;
}

/** What a way is looked for in: the game's maps, and the state that says which exits are there. */
export interface WayMaps {
    manifest: GameManifest | null;
    state: GameState;
    pinRules: readonly PinRule[];
}

/* an exit the plugin still holds back, or says is not there now, is no step of a way (MAP-658) */
function standsNow(
    exit: MapLandmark,
    { state, pinRules, placeId }: WayMaps & { placeId: string },
): boolean {
    /* a rule of one place (`at`) is asked with the exit's place, which needn't be the player's */
    const rulesAt = { ...state, locationId: placeId };
    const asExit = { ...exit, kind: 'exit' } as const;
    const reveal = findPinRevealWhen(asExit, pinRules, rulesAt);
    return (
        !isPinHidden(asExit, pinRules, rulesAt) &&
        (reveal === undefined || evaluate(reveal, state) === 'met') &&
        (exit.hiddenWhen === undefined || evaluate(exit.hiddenWhen, state) === 'unmet')
    );
}

/* An exit with only an `area` may reach one part of a place whose parts don't join (five fairy
 * fountains on one map): a way may end there, and never goes on through it. */
const leadsOnTo = (exit: MapLandmark, target: string): string | undefined => {
    const beyond = exitPlaceOf(exit);
    return exit.opensPlace !== undefined || beyond === target ? beyond : undefined;
};

/** The places from `from` to `to`, both included, by the fewest exits; of two ways as short, the one
 * whose exits are listed first. Empty where no exits join them, or the two are one place. */
export function wayToPlace(
    maps: WayMaps,
    { from, to }: { from: string | undefined; to: string | undefined },
): readonly string[] {
    if (!maps.manifest || from === undefined || to === undefined || from === to) return [];
    const exits = exitsByPlace(maps.manifest);
    const reachedBy = new Map<string, string | undefined>([[from, undefined]]);
    /* grows as it is walked: nearest places first */
    const places = [from];
    for (const placeId of places) {
        if (reachedBy.has(to)) break;
        for (const exit of exits.get(placeId) ?? []) {
            const beyond = leadsOnTo(exit, to);
            if (
                beyond === undefined ||
                reachedBy.has(beyond) ||
                !standsNow(exit, { ...maps, placeId })
            )
                continue;
            reachedBy.set(beyond, placeId);
            places.push(beyond);
        }
    }
    if (!reachedBy.has(to)) return [];
    const way: string[] = [];
    for (let at: string | undefined = to; at !== undefined; at = reachedBy.get(at)) way.unshift(at);
    return way;
}
