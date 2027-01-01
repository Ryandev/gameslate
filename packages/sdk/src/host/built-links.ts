import { effectiveLandmarkKind, type BuiltGame, type MapLandmark } from '../index.js';
import { findBuiltGame } from './built-game.js';

/*
 * Where the links and ways out of a game's built maps lead (docs/specs/game-support.md, SUPPORT-54). Asked of a
 * plugin's own build, never of a player's as it is read: one wrong link there would take the whole Map away.
 */

/** How many are named before the rest are only counted. */
const MOST_NAMED = 5;

const namedFew = (lines: readonly string[]) =>
    lines.length > MOST_NAMED
        ? `${lines.slice(0, MOST_NAMED).join('; ')}; and ${lines.length - MOST_NAMED} more`
        : lines.join('; ');

type Floors = Pick<BuiltGame, 'locations' | 'sharedLayers'>;

function floorsOf({ locations, sharedLayers }: Floors) {
    return [
        ...Object.entries(locations).flatMap(([place, { map }]) =>
            (map?.layers ?? []).map(({ landmarks }) => ({ place, landmarks })),
        ),
        ...sharedLayers.map(({ id, landmarks }) => ({ place: id, landmarks })),
    ];
}

/** What is wrong with the links between pins: a card looks for the other pin on its own floor alone. */
export function builtLinkProblems(built: Floors): string[] {
    const floors = floorsOf(built);
    const allPins = new Set(floors.flatMap(f => f.landmarks.map(lm => lm.id)));
    const whyNot = (to: string) => {
        if (allPins.has(to)) return 'a pin of another floor';
        return Object.hasOwn(built.locations, to)
            ? 'a place: a way out names it in opensPlace'
            : 'nothing in these maps';
    };
    const dead = floors.flatMap(({ place, landmarks }) => {
        const here = new Set(landmarks.map(lm => lm.id));
        return landmarks.flatMap(lm =>
            (lm.links ?? [])
                .filter(({ to }) => !here.has(to))
                .map(({ to }) => `"${lm.id}" in ${place} to "${to}" (${whyNot(to)})`),
        );
    });
    return dead.length === 0
        ? []
        : [
              `${dead.length} links in the built maps lead to no pin of their floor: ${namedFew(dead)}`,
          ];
}

const placeBehind = (lm: MapLandmark) =>
    effectiveLandmarkKind(lm) === 'exit' ? (lm.opensPlace ?? lm.area) : undefined;

/** The ways out to a place these maps don't have: a tap opens only their card. Said and not refused, for a build
 * of some of a game's discs has them too. */
export function waysToNoMap(built: Floors): string[] {
    const ways = floorsOf(built).flatMap(({ place, landmarks }) =>
        landmarks.flatMap(lm => {
            const to = placeBehind(lm);
            return to === undefined || built.locations[to]?.map
                ? []
                : [`"${lm.id}" in ${place} to "${to}"`];
        }),
    );
    return ways.length === 0
        ? []
        : [`${ways.length} ways out lead to a place with no built map: ${namedFew(ways)}`];
}

/** Both, of one game in a folder of built maps, whatever its support record is. */
export function checkBuiltLinks(...args: Parameters<typeof findBuiltGame>): {
    problems: string[];
    unchecked: string[];
} {
    const [, { gameId }] = args;
    try {
        const built = findBuiltGame(...args);
        if (built === undefined) return { problems: [], unchecked: [] };
        const named = (line: string) => `${gameId}: ${line}`;
        return {
            problems: builtLinkProblems(built).map(named),
            unchecked: waysToNoMap(built).map(named),
        };
    } catch (e) {
        /* Recovered: said as this game's problem, and the other games are still checked. */
        const why = e instanceof Error ? e.message : String(e);
        return { problems: [`${gameId}: its built maps can't be read: ${why}`], unchecked: [] };
    }
}
