import {
    effectiveLandmarkKind,
    filterHintGraph,
    getActiveObjectivesForDifficulty,
    objectivesById,
    objectiveStatusUnder,
    objectiveStatuses,
    variantShuffling,
    selectMapLayer,
    stateWithDrawnActors,
    type CustomMapPin,
    type GameManifest,
    type PackData,
    type GameState,
    type HintGraph,
    type MapLandmark,
    type MapLayer,
    type PinRule,
    type VariantShuffling,
    type SessionEvent,
} from '@gameslate/sdk';
import { getLandmarkDoneState, isDonePlace, isLandmarkHidden, makePinKey } from '../ai/llm.js';
import { inShownCategory, type CategoryShown } from '../map/pinVisibility.js';
import { noteLayer } from '../map/map-focus.js';
import { autoDoneWord } from '../map/pinDone.js';
import { logUnnamedCells } from '../map/unnamed-cell-log.js';
import {
    boundedActorText,
    findDifficultyLabel,
    promptAreaName,
    promptPinId,
    promptPinLabel,
} from './prompt-names.js';
import { DATA_RULE, dataSection, promptJson } from './prompt-data.js';
import { PROMPT_ACTORS_MAX, promptLiveState, type StageObjective } from './prompt-state.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';
import { inLayer, pinAsShown, pinAsShownOnMap, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/*
 * The system prompt for the AI companion: spoiler and hint-style rules and the reply tags, in the
 * core's own words; then, inside data sections (CHAT-09), the game, the player's live state, the
 * tapped pin, the pins on this map it may route to, notes, and the curated hints this tier allows.
 * No pack, registry, state or note text is written outside a data section.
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
    /** the game's spoiler level and reveals: what it keeps back never reaches the prompt (SPOILERS-15) */
    spoilers: SpoilerScope;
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
    /** the game has marked it done and it's still a place to go: "Opened" (MAP-63) */
    state?: string;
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
            ...(o.detail ? { detail: o.detail } : {}),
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
        ...(lm.holds ? { holds: lm.holds } : {}),
        ...(lm.links?.length ? { links: lm.links } : {}),
    };
}

/* MAP-63: a done pin leaves the list unless the game ticked it and it is still a place; a hidden one always */
function doneListing(
    lm: MapLandmark,
    p: SystemPromptParams,
    on: { rules: readonly PinRule[]; place: string },
): 'gone' | 'place' | 'open' {
    const done = getLandmarkDoneState(lm, p.state, p.manualDoneForGame, on);
    if (!done.done) return isLandmarkHidden(lm, p.state, on.rules, on.place) ? 'gone' : 'open';
    if (!isDonePlace(lm, done, p.pack?.catalogue.pinCategories)) return 'gone';
    return isLandmarkHidden(lm, p.state, on.rules, on.place) ? 'gone' : 'place';
}

/* Pins worth routing to: not calibration or enemies, for an active objective, not done or hidden,
 * not in a category the player hides.
 * Live NPCs are added once per label. */
function mapLandmarksFor(
    p: SystemPromptParams,
    activeObjSet: Set<string>,
    pinRules: readonly PinRule[],
): { mapLandmarks: PromptLandmark[]; npcsLeftOut: number; unseenPins: number } {
    const { state, manualDoneForGame } = p;
    const loc = p.manifest.locations[state.locationId];
    const mapLandmarks: PromptLandmark[] = [];
    let npcsLeftOut = 0;
    let unseenPins = 0;
    const pinCategories = p.pack?.catalogue.pinCategories;
    const sc = { scope: p.spoilers, state, pinRules, manualDoneForGame, pinCategories };
    if (loc?.map) {
        for (const layer of loc.map.layers) {
            /* SPOILERS-36: a floor the Map leaves out is no name for the model, nor its pins */
            const floorLeftOut = floorWithheld(layer, p.spoilers.level, state);
            for (const lm of layer.landmarks) {
                const kind = effectiveLandmarkKind(lm);
                if (kind === 'calibration' || kind === 'enemy') continue;
                if (lm.requiresObjective && !activeObjSet.has(lm.requiresObjective)) continue;
                const done = doneListing(lm, p, { rules: pinRules, place: state.locationId });
                if (done === 'gone') continue;
                if (!inShownCategory(lm, p.categoryShown)) continue;
                /* SPOILERS-15: only the pins the map draws by name, their context as it draws it */
                if (
                    floorLeftOut ||
                    pinSpoilerView(lm, state.locationId, inLayer(sc, layer)) !== 'shown'
                ) {
                    unseenPins += 1;
                    continue;
                }
                const listed = promptLandmark(
                    pinAsShown(lm, state.locationId, sc),
                    kind,
                    layer.name,
                );
                mapLandmarks.push(
                    done === 'place'
                        ? { ...listed, state: autoDoneWord(pinCategories, lm) }
                        : listed,
                );
            }
        }
        npcsLeftOut = addNpcLandmarks(loc.map, p, mapLandmarks);
    }
    return { mapLandmarks, npcsLeftOut, unseenPins };
}

/* A floor's name for the model: none where the Map leaves the floor out (SPOILERS-36). */
function floorNameFor(p: SystemPromptParams, layer: MapLayer | undefined): string {
    if (!layer || floorWithheld(layer, p.spoilers.level, p.state)) return '';
    return layer.name;
}

/* Live NPCs join the pins once per label (a pin may already name them). Their labels and ids are
 * the plugin's own text, so only a few short ones go (CHAT-08); returns how many were left out. */
function addNpcLandmarks(map: LocationMap, p: SystemPromptParams, into: PromptLandmark[]): number {
    const { state } = p;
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
            floor: floorNameFor(p, layerMeta),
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
                const layerMeta = loc?.map ? noteLayer(cp, loc.map.layers) : undefined;
                /* SPOILERS-36: a note on a floor the Map leaves out doesn't name it */
                const floor = layerMeta ? floorNameFor(p, layerMeta) : cp.layerId;
                mapLandmarks.push({
                    id: cp.id,
                    label: cp.label,
                    kind: 'note',
                    floor,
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

/* SPOILERS-15: the level in the core's words; the data below already leaves out what it keeps back */
const SPOILER_LEVEL_RULE: Record<SpoilerScope['level'], string> = {
    found: `The player chose to see only what they have found: name nothing they haven't found or reached yet.`,
    left: `The player chose to see what's left but not what it is: you may say how many things are left, never what or where they are.`,
    all: `The player chose to see everything: you may name what's ahead when they ask.`,
};

/** Who the companion is and the spoiler / hint-style rules (numbered 1-5). */
function guidanceLines(p: SystemPromptParams): string[] {
    const { maxTier } = p;
    return [
        `You are GameSlate, an authoritative printed-field-manual companion for the game whose title is in the GAME section.`,
        `GUIDING & SPOILER RULES:`,
        `1. Use your deep, accurate knowledge of that game for the player's CURRENT area (LIVE_STATE's "location") — including specific items, secrets, ledges, switches, characters, and room layouts. NEVER say "my notes don't cover this" or refuse to explain a spot in the current area. When a pin has "context" in MAP_LANDMARKS, that is the game's own map data for that exact spot: use it to tell the spot apart from similar ones and to describe the way there. A pin's "links" say what connects to what ("Opened by" a switch, "Through" a door): when the player asks how to open or reach something, follow its links to the pin that does it, name that pin, and offer a waypoint to it.`,
        `2. Ground your advice in LIVE_STATE: check what items, abilities and conditions (LIVE_STATE's "timeOrDifficulty", when present) the player actually has right now. If reaching a spot requires something they do NOT yet have in LIVE_STATE, tell them clearly what is needed without spoiling late-game plot twists.`,
        `3. NEVER spoil future dungeons, unreached regions, story twists, or bosses beyond the player's current stage/progress. ${SPOILER_LEVEL_RULE[p.spoilers.level]}`,
        `4. Match the requested Hint Style (Tier ${maxTier}):`,
        `   - Tier 1 (Subtle): 1-2 short sentences giving a gentle observational nudge toward the right vantage point, mechanic, or NPC without handing over the whole solution.`,
        `   - Tier 2 (Guided): Clear, practical direction explaining how to reach or solve it from their current area and what reward/purpose it serves.`,
        `   - Tier 3 (Direct): Exact step-by-step instructions.`,
        `5. Keep prose crisp and concise (2-3 short paragraphs max), with zero emojis or filler. Never read coordinates out to the player: describe places by landmarks, rooms and directions. Coordinate axes in MAP_LANDMARKS are [X (East+), Y (Elevation+), Z (${p.pack?.world.northIsPositiveZ ? 'North+ / South-' : 'South+ / North-'})].`,
    ];
}

/* The tapped pin as its data section shows it. A live actor's id and label are the plugin's text:
 * over the bound, the pin goes by core words and without an id, so no route tag either (CHAT-08). */
function focusedPinData(focused: MapLandmark) {
    const id = promptPinId(focused);
    return {
        ...(id === undefined ? {} : { id }),
        label: promptPinLabel(focused),
        coords: focused.world,
        ...(focused.context ? { context: focused.context } : {}),
        ...(focused.holds ? { holds: focused.holds } : {}),
        ...(focused.links?.length ? { links: focused.links } : {}),
    };
}

/* Rule 6 for a tapped pin, in the core's words: what the pin is comes from FOCUSED_PIN. */
function focusedPinLine(focused: MapLandmark, allowMapTrail: boolean | undefined): string {
    const trail =
        allowMapTrail && promptPinId(focused) !== undefined
            ? ` and end your reply with [[TRAIL:<FOCUSED_PIN's "id">|Route to <FOCUSED_PIN's "label">]].`
            : '.';
    return `6. FOCUSED MAP PIN: The player specifically tapped the pin in the FOCUSED_PIN section. Its "context", when present, is the game's own map data for that spot, and its "links" say what connects to it. Answer specifically about THIS single spot (distinguishing it from any other similar pins in the area)${trail}`;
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
function referenceSections(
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
        out.push(
            ``,
            `MAP_LANDMARKS (the pins on this map you may route to):`,
            ...dataSection('MAP_LANDMARKS', promptJson(mapLandmarks)),
        );
    }

    if (otherLocationNotes.length > 0) {
        out.push(
            ``,
            `PLAYER_BREADCRUMB_NOTES_ELSEWHERE (personal notes dropped by the player in other areas):`,
            ...dataSection('PLAYER_BREADCRUMB_NOTES_ELSEWHERE', promptJson(otherLocationNotes)),
        );
    }

    if (allowedHints.length > 0) {
        out.push(
            ``,
            `CURATED_AREA_NOTES (supplemental reference if relevant to the question):`,
            ...dataSection('CURATED_AREA_NOTES', promptJson(allowedHints, 2)),
        );
    } else if (variantShuffling(state, p.pack?.catalogue) === 'shuffled') {
        out.push(
            ``,
            `SHUFFLED_ITEMS_NOTE: the game is played in a variant whose item locations are shuffled (GAME's "variant"), so explain how to physically reach a spot without assuming what's there in the original game.`,
        );
    }
    return out;
}

/* The game itself: its title, and the variant's label when the shuffled note names it. */
function gameData(p: SystemPromptParams) {
    const { manifest, state, pack } = p;
    const shuffled = variantShuffling(state, pack?.catalogue) === 'shuffled';
    const variant = shuffled
        ? pack?.catalogue.variants?.find(v => v.id === state.variant)?.label
        : undefined;
    return { title: manifest.title, ...(variant === undefined ? {} : { variant }) };
}

/* SPOILERS-15: curated notes only at levels 2 and 3, and never one naming something unseen */
function hintsForLevel<T>(scope: SpoilerScope, hints: T[]): T[] {
    if (scope.level === 'found') return [];
    return hints.filter(h => !scope.namesUnseen(JSON.stringify(h)));
}

export function buildSpoilerSafeSystemPrompt(given: SystemPromptParams): string {
    /* MAP-152: an actor in a cell the level keeps off the Map is not in what the model is told */
    const layers = given.manifest.locations[given.state.locationId]?.map?.layers ?? [];
    logUnnamedCells(given.state.enemies, layers);
    logUnnamedCells(given.state.npcs, layers);
    const params: SystemPromptParams = {
        ...given,
        state: stateWithDrawnActors(given.state, layers, given.spoilers.level),
    };
    const { manifest, hintGraph, state, maxTier, pack } = params;
    const shuffling = variantShuffling(state, pack?.catalogue);
    const activeObjectives = stageObjectives(manifest, state, shuffling);
    const objectives = objectivesById(manifest);
    const diffRanks = manifest.difficulties
        ? Object.fromEntries(Object.entries(manifest.difficulties).map(([k, v]) => [k, v.rank]))
        : undefined;
    const allowedHints = hintsForLevel(
        params.spoilers,
        hintGraph
            ? filterHintGraph(hintGraph, state, maxTier, {
                  shuffled: shuffling !== 'plain',
                  difficultyRanks: diffRanks,
                  objectives,
              })
            : [],
    );
    const { mapLandmarks, npcsLeftOut, unseenPins } = mapLandmarksFor(
        params,
        new Set(activeObjectives.map(o => o.id)),
        pack?.catalogue.pinRules ?? [],
    );
    const otherLocationNotes = addPlayerNotes(params, mapLandmarks);
    const diffLabel = findDifficultyLabel(manifest, state.difficulty);
    const focused =
        params.focusedLandmark && pinAsShownOnMap(params.focusedLandmark, layers, params);
    return [
        ...guidanceLines(params),
        ...directiveLines(params, mapLandmarks.length),
        ``,
        DATA_RULE,
        ``,
        `GAME:`,
        ...dataSection('GAME', promptJson(gameData(params))),
        ``,
        `LIVE_STATE:`,
        ...dataSection(
            'LIVE_STATE',
            promptLiveState({
                ...params,
                diffLabel,
                stage: activeObjectives,
                allObjectives: objectiveStatuses(objectives, state, shuffling),
                npcsLeftOut,
                unseenPins,
            }),
        ),
        ...(focused
            ? [
                  ``,
                  `FOCUSED_PIN (the pin the player tapped):`,
                  ...dataSection('FOCUSED_PIN', promptJson(focusedPinData(focused))),
              ]
            : []),
        ...referenceSections(params, { mapLandmarks, otherLocationNotes, allowedHints }),
    ].join('\n');
}
