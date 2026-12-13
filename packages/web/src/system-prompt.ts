import {
    effectiveLandmarkKind,
    filterHintGraph,
    getActiveObjectivesForDifficulty,
    objectivesById,
    objectiveStatusUnder,
    objectiveStatuses,
    variantShuffling,
    selectMapLayer,
    type CustomMapPin,
    type GameManifest,
    type PackData,
    type GameState,
    type HintGraph,
    type MapLandmark,
    type PinRule,
    type VariantShuffling,
    type SessionEvent,
} from '@gameslate/sdk';
import { getLandmarkDoneState, isLandmarkHidden, makePinKey } from './llm.js';
import { inShownCategory, type CategoryShown } from './pinVisibility.js';
import {
    boundedActorText,
    findDifficultyLabel,
    promptAreaName,
    promptPinId,
    promptPinLabel,
} from './prompt-names.js';
import { PROMPT_ACTORS_MAX, promptLiveState, type StageObjective } from './prompt-state.js';

/*
 * The system prompt for the AI companion: spoiler and hint-style rules, then the player's live
 * state, the pins on this map it may route to, notes, and the curated hints this tier allows.
 */

export interface SystemPromptParams {
    manifest: GameManifest;
    hintGraph: HintGraph | null;
    state: GameState;
    recentEvents: SessionEvent[];
    maxTier: 1 | 2 | 3;
    allowMapTrail?: boolean;
    includeReplyActions?: boolean;
    focusedLandmark?: MapLandmark;
    manualDoneForGame?: Set<string>;
    customPinsForGame?: CustomMapPin[];
    /** Pin rules + AI facts; absent for games without a pack yet. */
    pack?: PackData;
    /** the pack's facts about the live state, computed by the daemon */
    progressFacts?: readonly string[];
    /** whether pins of this category may be listed (`categoryOfferedFor`): a hidden spoiler isn't */
    categoryShown: CategoryShown;
}

type LocationMap = NonNullable<GameManifest['locations'][string]['map']>;

interface PromptLandmark {
    id: string;
    label: string;
    kind: string;
    floor: string;
    coords: [number, number, number];
    objectiveId?: string;
    note?: string;
    /** what the pack says about the spot (which one it is, where, how it's reached) */
    context?: string;
    /** how it connects to other pins: e.g. "Opened by" → a switch's id */
    links?: Array<{ label: string; to: string }>;
}

/** This stage's objectives for the current difficulty, with status and progress counts. */
function stageObjectives(
    manifest: GameManifest,
    state: GameState,
    shuffling: VariantShuffling,
): StageObjective[] {
    return getActiveObjectivesForDifficulty(manifest, state.locationId, state.difficulty).map(o => {
        const prog = state.objectiveProgress?.[o.id];
        return {
            id: o.id,
            label: o.label,
            status: objectiveStatusUnder(o, state, shuffling),
            ...(prog
                ? {
                      progress: `${prog.current}/${prog.target}`,
                      remaining: Math.max(0, prog.target - prog.current),
                  }
                : {}),
        };
    });
}

/** A pin as the prompt lists it, with what the pack says about it and its links. */
function promptLandmark(lm: MapLandmark, kind: string, floor: string): PromptLandmark {
    return {
        id: lm.id,
        label: lm.label,
        kind,
        floor,
        coords: lm.world,
        ...(lm.requiresObjective ? { objectiveId: lm.requiresObjective } : {}),
        ...(lm.context ? { context: lm.context } : {}),
        ...(lm.links?.length ? { links: lm.links } : {}),
    };
}

/* Pins worth routing to: not calibration or enemies, for an active objective, not done or hidden,
 * not in a category the player hides.
 * Live NPCs are added once per label. */
function mapLandmarksFor(
    p: SystemPromptParams,
    activeObjSet: Set<string>,
    pinRules: readonly PinRule[],
): { mapLandmarks: PromptLandmark[]; npcsLeftOut: number } {
    const { state, manualDoneForGame } = p;
    const loc = p.manifest.locations[state.locationId];
    const mapLandmarks: PromptLandmark[] = [];
    let npcsLeftOut = 0;
    if (loc?.map) {
        for (const layer of loc.map.layers) {
            for (const lm of layer.landmarks) {
                const kind = effectiveLandmarkKind(lm);
                if (kind === 'calibration' || kind === 'enemy') continue;
                if (lm.requiresObjective && !activeObjSet.has(lm.requiresObjective)) continue;
                if (getLandmarkDoneState(lm, state, manualDoneForGame, pinRules).done) continue;
                if (isLandmarkHidden(lm, state, pinRules)) continue;
                if (!inShownCategory(lm, p.categoryShown)) continue;
                mapLandmarks.push(promptLandmark(lm, kind, layer.name));
            }
        }
        npcsLeftOut = addNpcLandmarks(loc.map, state, mapLandmarks);
    }
    return { mapLandmarks, npcsLeftOut };
}

/* Live NPCs join the pins once per label (a pin may already name them). Their labels and ids are
 * the plugin's own text, so only a few short ones go (CHAT-08); returns how many were left out. */
function addNpcLandmarks(map: LocationMap, state: GameState, into: PromptLandmark[]): number {
    const existingNpcLabels = new Set(
        into.filter(m => m.kind === 'npc').map(m => m.label.toLowerCase()),
    );
    const fits = (text: string) => boundedActorText(text) !== undefined;
    let added = 0;
    let leftOut = 0;
    for (const np of state.npcs ?? []) {
        if (existingNpcLabels.has(np.label.toLowerCase())) continue;
        existingNpcLabels.add(np.label.toLowerCase());
        if (added >= PROMPT_ACTORS_MAX || !fits(np.label) || !fits(np.id)) {
            leftOut += 1;
            continue;
        }
        added += 1;
        const sel = selectMapLayer(
            map,
            { x: np.x, y: np.y, z: np.z, headingDeg: 0, roomId: np.roomId },
            null,
            0,
        );
        const layerMeta = map.layers.find(l => l.id === sel.layerId) ?? map.layers[0];
        into.push({
            id: np.id,
            label: np.label,
            kind: 'npc',
            floor: layerMeta?.name ?? '',
            coords: [np.x, np.y, np.z],
        });
    }
    return leftOut;
}

/** The player's own notes: here they join the map pins; elsewhere they're listed by area. */
function addPlayerNotes(
    p: SystemPromptParams,
    mapLandmarks: PromptLandmark[],
): Array<{ location: string; label: string; note?: string }> {
    const { manifest, state, customPinsForGame, manualDoneForGame } = p;
    const loc = manifest.locations[state.locationId];
    const otherLocationNotes: Array<{ location: string; label: string; note?: string }> = [];
    if (customPinsForGame && customPinsForGame.length > 0) {
        for (const cp of customPinsForGame) {
            const doneKey = makePinKey(cp.locationId, cp.id);
            if (manualDoneForGame?.has(doneKey)) continue;
            if (cp.locationId === state.locationId) {
                const layerMeta = loc?.map?.layers.find(l => l.id === cp.layerId);
                mapLandmarks.push({
                    id: cp.id,
                    label: cp.label,
                    kind: 'note',
                    floor: layerMeta?.name ?? cp.layerId,
                    coords: cp.world,
                    ...(cp.note ? { note: cp.note } : {}),
                });
            } else {
                const otherLocName = promptAreaName(manifest, cp.locationId);
                otherLocationNotes.push({
                    location: otherLocName,
                    label: cp.label,
                    ...(cp.note ? { note: cp.note } : {}),
                });
            }
        }
    }
    return otherLocationNotes;
}

/** Who the companion is and the spoiler / hint-style rules (numbered 1-5). */
function guidanceLines(p: SystemPromptParams, diffLabel: string | undefined): string[] {
    const { manifest, state, maxTier } = p;
    return [
        `You are GameSlate, an authoritative printed-field-manual companion for "${manifest.title}".`,
        `GUIDING & SPOILER RULES:`,
        `1. Use your deep, accurate knowledge of "${manifest.title}" for the player's CURRENT area (${promptAreaName(manifest, state.locationId)}) — including specific items, secrets, ledges, switches, characters, and room layouts. NEVER say "my notes don't cover this" or refuse to explain a spot in the current area. When a pin has "context" in MAP_LANDMARKS, that is the game's own map data for that exact spot: use it to tell the spot apart from similar ones and to describe the way there. A pin's "links" say what connects to what ("Opened by" a switch, "Through" a door): when the player asks how to open or reach something, follow its links to the pin that does it, name that pin, and offer a waypoint to it.`,
        `2. Ground your advice in LIVE_STATE: check what items, abilities and conditions (${diffLabel ?? 'current'}) the player actually has right now. If reaching a spot requires something they do NOT yet have in LIVE_STATE, tell them clearly what is needed without spoiling late-game plot twists.`,
        `3. NEVER spoil future dungeons, unreached regions, story twists, or bosses beyond the player's current stage/progress.`,
        `4. Match the requested Hint Style (Tier ${maxTier}):`,
        `   - Tier 1 (Subtle): 1-2 short sentences giving a gentle observational nudge toward the right vantage point, mechanic, or NPC without handing over the whole solution.`,
        `   - Tier 2 (Guided): Clear, practical direction explaining how to reach or solve it from their current area and what reward/purpose it serves.`,
        `   - Tier 3 (Direct): Exact step-by-step instructions.`,
        `5. Keep prose crisp and concise (2-3 short paragraphs max), with zero emojis or filler. Never read coordinates out to the player: describe places by landmarks, rooms and directions. Coordinate axes in MAP_LANDMARKS are [X (East+), Y (Elevation+), Z (${p.pack?.world.northIsPositiveZ ? 'North+ / South-' : 'South+ / North-'})].`,
    ];
}

/* Rule 6 for a tapped pin. A live actor's id and label are the plugin's text: over the bound,
 * the pin goes by core words and without an id, so no route tag either (CHAT-08). */
function focusedPinLine(focused: MapLandmark, allowMapTrail: boolean | undefined): string {
    const id = promptPinId(focused);
    const label = promptPinLabel(focused);
    const coords = `at coords [${focused.world.join(', ')}]`;
    const pin =
        id === undefined ? `${label} (${coords})` : `map pin "${id}" ("${label}" ${coords})`;
    const context = focused.context ? ` The game's map data for it: ${focused.context}` : '';
    const links = focused.links?.length
        ? ` Its links: ${focused.links.map(l => `${l.label} ${l.to}`).join('; ')}.`
        : '';
    const trail =
        allowMapTrail && id !== undefined
            ? ` and end your reply with [[TRAIL:${id}|Route to ${label}]].`
            : '.';
    return `6. FOCUSED MAP PIN: The player specifically tapped ${pin}.${context}${links} Answer specifically about THIS single spot (distinguishing it from any other similar pins in the area)${trail}`;
}

/** Rules 6-7: route tags for a focused pin or the map, and the reply's action buttons. */
function directiveLines(p: SystemPromptParams, landmarkCount: number): string[] {
    const { focusedLandmark, allowMapTrail, maxTier, includeReplyActions } = p;
    const out: string[] = [];
    if (focusedLandmark) {
        out.push(focusedPinLine(focusedLandmark, allowMapTrail));
    } else if (allowMapTrail && landmarkCount > 0 && maxTier >= 2) {
        out.push(
            `6. MAP TRAIL DIRECTIVE: When the user asks how to reach a specific chest, key, NPC, or objective that matches a specific entry in MAP_LANDMARKS, briefly note that you marked it on their map and append near the end: [[TRAIL:landmark_id|Short Route Title]] (only include the single target landmark ID unless another landmark is a true intermediate doorway on the way — never chain two separate treasure chests together).`,
        );
    }

    if (includeReplyActions) {
        out.push(
            `7. FOLLOW-UP ACTION BUTTONS: At the very end of your reply (after your prose and any [[TRAIL:...]] tag), output contextual action tags on separate lines:`,
            `   - [[WAYPOINT:landmark_id|Set waypoint to <Name>]] for up to 3 distinct relevant destinations, exits, doorways, grottos, chests, or NPCs in MAP_LANDMARKS (check playerCoords so you prioritize exits/targets ahead of the player rather than checkpoints they already passed, plus worthwhile uncollected POIs/doors in this area; use exact ids from MAP_LANDMARKS).`,
            `   - [[ASK:<Short Question>|Specific follow-up question]] for 1 to 2 natural follow-up questions tailored to the items, NPCs, puzzles, or next region in your answer (keep button labels <= 30 chars, zero emojis).`,
        );
    }
    return out;
}

/** Pins it may route to, notes elsewhere, and curated hints (or the randomizer caveat). */
function referenceLines(
    p: SystemPromptParams,
    r: {
        mapLandmarks: PromptLandmark[];
        otherLocationNotes: Array<{ location: string; label: string; note?: string }>;
        allowedHints: unknown[];
    },
): string[] {
    const { state } = p;
    const { mapLandmarks, otherLocationNotes, allowedHints } = r;
    const out: string[] = [];
    if (mapLandmarks.length > 0) {
        out.push(``, `MAP_LANDMARKS:`, JSON.stringify(mapLandmarks));
    }

    if (otherLocationNotes.length > 0) {
        out.push(
            ``,
            `PLAYER_BREADCRUMB_NOTES_ELSEWHERE (personal notes dropped by the player in other areas):`,
            JSON.stringify(otherLocationNotes),
        );
    }

    if (allowedHints.length > 0) {
        out.push(
            ``,
            `CURATED_AREA_NOTES (supplemental reference if relevant to the question):`,
            JSON.stringify(allowedHints, null, 2),
        );
    } else if (variantShuffling(state, p.pack?.catalogue) === 'shuffled') {
        const label = p.pack?.catalogue.variants?.find(v => v.id === state.variant)?.label;
        out.push(
            ``,
            `SHUFFLED_ITEMS_NOTE: ${label} — item locations are shuffled, so explain how to physically reach a spot without assuming what's there in the original game.`,
        );
    }
    return out;
}

export function buildSpoilerSafeSystemPrompt(params: SystemPromptParams): string {
    const { manifest, hintGraph, state, maxTier, pack } = params;
    const shuffling = variantShuffling(state, pack?.catalogue);
    const activeObjectives = stageObjectives(manifest, state, shuffling);
    const objectives = objectivesById(manifest);
    const diffRanks = manifest.difficulties
        ? Object.fromEntries(Object.entries(manifest.difficulties).map(([k, v]) => [k, v.rank]))
        : undefined;
    const allowedHints = hintGraph
        ? filterHintGraph(hintGraph, state, maxTier, {
              shuffled: shuffling !== 'plain',
              difficultyRanks: diffRanks,
              objectives,
          })
        : [];
    const { mapLandmarks, npcsLeftOut } = mapLandmarksFor(
        params,
        new Set(activeObjectives.map(o => o.id)),
        pack?.catalogue.pinRules ?? [],
    );
    const otherLocationNotes = addPlayerNotes(params, mapLandmarks);
    const diffLabel = findDifficultyLabel(manifest, state.difficulty);
    return [
        ...guidanceLines(params, diffLabel),
        ...directiveLines(params, mapLandmarks.length),
        ``,
        `LIVE_STATE:`,
        promptLiveState({
            ...params,
            diffLabel,
            stage: activeObjectives,
            allObjectives: objectiveStatuses(objectives, state, shuffling),
            npcsLeftOut,
        }),
        ...referenceLines(params, { mapLandmarks, otherLocationNotes, allowedHints }),
    ].join('\n');
}
