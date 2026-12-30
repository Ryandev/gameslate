import {
    joinLevels,
    levelsHere,
    type GameManifest,
    type MapLandmark,
    type Position3D,
} from '@mabelguide/sdk';
import { boundedName, isSendableId } from './prompt-limits.js';

/*
 * How the AI prompt and the questions it is asked name the area, the difficulty and a live actor
 * (CHAT-08, security audit M4). A plugin's own ids and labels can carry what it read from game
 * memory, so text the installed registry doesn't name is replaced by the core's own words.
 */

/** an actor's label or id the prompt may carry (real labels run to about 20 characters; the
 * longest id in a pinned plugin's state is 39) */
export const PROMPT_ACTOR_TEXT_MAX_CHARS = 48;
export const UNLISTED_AREA = "an area the game's map data doesn't list";

/**
 * The area's registry name (with its act), or undefined when the registry doesn't list it, or
 * lists one longer than a question carries (CHAT-24). Out of
 * context, where the pack gives levels, the whole list: "Lea Monde › Wine Cellar › Gallows"
 * (MAP-39), ending at the floor the player is on when `position` says which.
 */
export function findAreaName(
    manifest: GameManifest,
    locationId: string,
    position?: Position3D | null,
): string | undefined {
    const loc = manifest.locations[locationId];
    if (!loc) return undefined;
    const name = `${joinLevels(levelsHere(loc, position))}${loc.act ? ` (${loc.act})` : ''}`;
    return boundedName(name);
}

/**
 * The room number a question may say (CHAT-31): the one the pack lists on a floor of the place's
 * map (`rooms`), so it is a number the pack means as a room. A number nothing lists (a spot code,
 * an internal id) is undefined, as is no room read.
 */
export function listedRoomId(
    manifest: GameManifest,
    locationId: string,
    position?: Position3D | null,
): number | undefined {
    const roomId = position?.roomId;
    if (roomId === undefined) return undefined;
    const layers = manifest.locations[locationId]?.map?.layers ?? [];
    return layers.some(l => l.rooms.includes(roomId)) ? roomId : undefined;
}

/** The area as the prompt and the chips name it. */
export function promptAreaName(
    manifest: GameManifest,
    locationId: string,
    position?: Position3D | null,
): string {
    return findAreaName(manifest, locationId, position) ?? UNLISTED_AREA;
}

/** The difficulty's registry label; undefined when absent or unlisted (left out of the prompt). */
export function findDifficultyLabel(
    manifest: GameManifest,
    difficulty: string | undefined,
): string | undefined {
    return difficulty === undefined ? undefined : manifest.difficulties?.[difficulty]?.label;
}

/** A plugin's text within the actor bound, or undefined. */
export function boundedActorText(text: string): string | undefined {
    return text.length <= PROMPT_ACTOR_TEXT_MAX_CHARS ? text : undefined;
}

const isActor = (lm: Pick<MapLandmark, 'kind'>) => lm.kind === 'enemy' || lm.kind === 'npc';

/** A pin's label as a question may carry it: a live actor's over-long label becomes core words. */
export function promptPinLabel(lm: Pick<MapLandmark, 'kind' | 'label'>): string {
    if (!isActor(lm)) return lm.label;
    return boundedActorText(lm.label) ?? (lm.kind === 'enemy' ? 'this enemy' : 'this character');
}

/** A pin's id as the prompt may carry it: undefined for one over the limit, a live actor's sooner. */
export function promptPinId(lm: Pick<MapLandmark, 'kind' | 'id'>): string | undefined {
    if (isActor(lm)) return boundedActorText(lm.id);
    return isSendableId(lm.id) ? lm.id : undefined;
}
