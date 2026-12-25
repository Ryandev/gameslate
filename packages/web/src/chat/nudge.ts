import type {
    CollectibleEntry,
    LocationMapConfig,
    GameState,
    MapLandmark,
    MapLayer,
    MapTrail,
    PinRule,
    Position3D,
} from '@gameslate/sdk';
import type { getActiveObjectivesForDifficulty } from '@gameslate/sdk';
import { effectiveLandmarkKind, getObjectiveStatus } from '@gameslate/sdk';
import type { PinCategory } from '@gameslate/sdk';
import type { DisplayTurn } from '../settings/appConfig.js';
import { pinMatchesEntry } from '../widgets/pins.js';
import type { ReplyAction } from '../ai/llm.js';
import type { NudgeCardState } from '../map/map-types.js';
import { getLandmarkDoneState } from '../ai/llm.js';
import { inLayer, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { inShownCategory, type CategoryShown } from '../map/pinVisibility.js';

export type LocationMap = LocationMapConfig;
export type ActiveObjective = ReturnType<typeof getActiveObjectivesForDifficulty>[number];

/** A pin on the current map, with the layer (floor) it's on. */
export interface PinOnMap {
    lm: MapLandmark;
    layerId: string;
}

/** Most nudge actions a card shows. */
const MAX_NUDGE_ACTIONS = 6;

export function findPinOnMap(
    map: LocationMap,
    matches: (lm: MapLandmark, layer: MapLayer) => boolean,
): PinOnMap | null {
    for (const layer of map.layers) {
        const lm = layer.landmarks.find(lm => matches(lm, layer));
        if (lm) return { lm, layerId: layer.id };
    }
    return null;
}

/**
 * The spot a nudge may highlight: an unfinished pin of the first incomplete stage objective on
 * THIS map, else any unfinished objective pin here. Null means "say it, don't point at the map".
 */
export interface PinProgress {
    state: GameState;
    /** item locations may be randomised (`variantShuffling` isn't `plain`) */
    shuffled: boolean;
    manualDone: Set<string>;
    pinRules: readonly PinRule[];
    pinCategories?: readonly PinCategory[];
    /** whether pins of this category may be offered (`categoryOfferedFor`): never nudge to a hidden one */
    categoryShown: CategoryShown;
    /** the game's spoiler level: never nudge to a pin it keeps back (SPOILERS-16) */
    spoilers: SpoilerScope;
}

export function pickNudgeTarget(
    map: LocationMap,
    objectives: readonly ActiveObjective[],
    { state, manualDone, pinRules, pinCategories, shuffled, categoryShown, spoilers }: PinProgress,
): PinOnMap | null {
    /* an objective that may be done (items unread) is never pointed at: that would be a guess */
    const unknown = new Set(
        objectives.filter(o => getObjectiveStatus(o, state, shuffled) === 'unknown').map(o => o.id),
    );
    const open = (lm: MapLandmark, layer: MapLayer) =>
        !(lm.requiresObjective !== undefined && unknown.has(lm.requiresObjective)) &&
        effectiveLandmarkKind(lm) !== 'calibration' &&
        inShownCategory(lm, categoryShown) &&
        !getLandmarkDoneState(lm, state, manualDone, { rules: pinRules, place: state.locationId })
            .done &&
        pinSpoilerView(
            lm,
            state.locationId,
            inLayer(
                { scope: spoilers, state, pinRules, manualDoneForGame: manualDone, pinCategories },
                layer,
            ),
        ) === 'shown';
    for (const obj of objectives) {
        if (getObjectiveStatus(obj, state, shuffled) === 'complete') continue;
        const pin = findPinOnMap(
            map,
            (lm, layer) => lm.requiresObjective === obj.id && open(lm, layer),
        );
        if (pin) return pin;
    }
    /* the stated kind: a pin that is an objective only by its requiresObjective was matched
     * above, or its objective is inactive (not for this difficulty) or already complete */
    return findPinOnMap(map, (lm, layer) => lm.kind === 'objective' && open(lm, layer));
}

/** Wayfind target: the pin on the CURRENT map that stands for this collectible, if any. */
export function collectiblePinOnMap(
    map: LocationMap | undefined,
    locationId: string,
    entry: CollectibleEntry,
): PinOnMap | null {
    if (!map || entry.locationId !== locationId) return null;
    return findPinOnMap(map, lm => pinMatchesEntry(lm, entry));
}

export function nudgeTrail(target: PinOnMap): MapTrail {
    const { lm, layerId } = target;
    return {
        label: 'Nudge',
        objectiveId: lm.requiresObjective,
        nudgeOnly: true,
        waypoints: [{ landmarkId: lm.id, world: lm.world, label: lm.label, layerId }],
    };
}

export function nudgeQuery(tier: 1 | 2): string {
    return tier === 1
        ? 'Give me a 2-sentence subtle directional nudge for what I should be doing next right now based on my live location, room, inventory (never tell me to get an item I already have in LIVE_STATE.inventory, or one in LIVE_STATE.inventoryNotRead, which I may have!), counters, and incomplete objectives.'
        : 'Give me a clear, practical 2-3 sentence direction on exactly what to do next from my current room/location using the items I already have in LIVE_STATE.inventory.';
}

/** The reply's actions, led by a waypoint to the highlighted pin when the AI didn't offer one. */
export function withNudgeWaypoint(actions: ReplyAction[], target: PinOnMap | null): ReplyAction[] {
    const merged = [...actions];
    if (target) {
        const { lm, layerId } = target;
        const offered = merged.some(a => a.kind === 'waypoint' && a.landmarkId === lm.id);
        if (!offered) {
            merged.unshift({
                kind: 'waypoint',
                id: `wp-${lm.id}`,
                label: `Set waypoint to ${lm.label}`,
                targetName: lm.label,
                landmarkId: lm.id,
                world: lm.world,
                layerId,
                objectiveId: lm.requiresObjective,
            });
        }
    }
    return merged.slice(0, MAX_NUDGE_ACTIONS);
}

/** A route from the player (when their position is known) to one target. */
export function routeWaypoints(
    from: Position3D | null | undefined,
    to: MapTrail['waypoints'][number],
): MapTrail['waypoints'] {
    if (!from) return [to];
    return [{ world: [from.x, from.y, from.z], label: 'Start' }, to];
}

/** The conversation to continue in Chat: the saved turns plus the nudge (if it isn't there yet). */
export function seedTurnsWithNudge(
    turns: DisplayTurn[],
    nudge: NudgeCardState | null,
): DisplayTurn[] {
    const text = nudge && !nudge.loading ? nudge.text.trim() : '';
    if (!nudge || !text || turns[turns.length - 1]?.content === text) return turns;
    return [
        ...turns,
        /* the core's own fixed words */
        {
            role: 'user',
            content: 'What should I focus on next from here?',
            tier: nudge.tier,
            asked: 'typed',
        },
        {
            role: 'assistant',
            content: text,
            tier: nudge.tier,
            metaNote: 'From Map Nudge',
            actions: nudge.actions,
        },
    ];
}
