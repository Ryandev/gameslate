import type { GameManifest, MapLandmark } from '@gameslate/sdk';

/*
 * How the AI prompt and the questions it is asked name the area, the difficulty and a live actor
 * (CHAT-08, security audit M4). A plugin's own ids and labels can carry what it read from game
 * memory, so text the installed registry doesn't name is replaced by the core's own words.
 */

/** an actor's label or id the prompt may carry (real labels run to about 20 characters; the
 * longest id in a pinned plugin's state is 39) */
export const PROMPT_ACTOR_TEXT_MAX_CHARS = 48;
export const UNLISTED_AREA = "an area the game's map data doesn't list";

/** The area's registry name (with its act), or undefined when the registry doesn't list it. */
export function findAreaName(manifest: GameManifest, locationId: string): string | undefined {
    const loc = manifest.locations[locationId];
    return loc ? `${loc.name}${loc.act ? ` (${loc.act})` : ''}` : undefined;
}

/** The area as the prompt and the chips name it. */
export function promptAreaName(manifest: GameManifest, locationId: string): string {
    return findAreaName(manifest, locationId) ?? UNLISTED_AREA;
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

/** A pin's id as the prompt may carry it: undefined for a live actor's over-long id. */
export function promptPinId(lm: Pick<MapLandmark, 'kind' | 'id'>): string | undefined {
    return isActor(lm) ? boundedActorText(lm.id) : lm.id;
}
