import {
    filterHintGraph,
    getActiveObjectivesForDifficulty,
    objectivesById,
    objectiveStatusUnder,
    objectiveStatuses,
    variantShuffling,
    stateWithDrawnActors,
    type FilteredHint,
    type GameManifest,
    type GameState,
    type MapLandmark,
    type VariantShuffling,
} from '@mabelguide/sdk';
import { logUnnamedCells } from '../map/unnamed-cell-log.js';
import { pinAsShownOnMap } from '../spoilers/pinSpoilers.js';
import { hintForLevel } from './hint-parts.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { DATA_RULE, dataSection, promptJson } from './prompt-data.js';
import { guideSection } from './prompt-guide.js';
import {
    addPlayerNotes,
    landmarksThatFit,
    mapLandmarksFor,
    shortNote,
    type OtherNote,
    type PromptLandmark,
} from './prompt-landmarks.js';
import {
    boundedName,
    fitList,
    isLongText,
    isSendableId,
    PROMPT_LIMITS,
    withoutLongTexts,
} from './prompt-limits.js';
import { findDifficultyLabel, promptPinId, promptPinLabel } from './prompt-names.js';
import type { SystemPromptParams } from './prompt-params.js';
import { referenceEntries, type PromptEntry } from './prompt-reference.js';
import { roomSection, roomThingsHere } from './prompt-room.js';
import { directiveLines, guidanceLines } from './prompt-rules.js';
import { promptLiveState, type StageObjective } from './prompt-state.js';

/*
 * The system prompt for the AI companion: spoiler and hint-style rules and the reply tags, in the
 * core's own words; then, inside data sections (CHAT-09), the game, the player's live state, the
 * tapped pin, the room's things, the guide's step, the Ref entries the question is about, the pins
 * on this map it may route to, notes, and the curated hints this tier allows.
 * No pack, registry, state or note text is written outside a data section.
 */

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

const LONG_PIN = 'a pin whose name is too long to send';

/* The tapped pin as its data section shows it, within its limit as sent: its links go first, then
 * what it holds, then its other words. An id or a live actor's label over its bound is the plugin's
 * text: the pin goes by core words and without an id, so no route tag either (CHAT-08). */
function focusedPinData(focused: MapLandmark): unknown {
    const fits = (value: unknown) => promptJson(value).length <= PROMPT_LIMITS.focusedPin;
    const id = promptPinId(focused);
    const named = (label: string) => ({
        ...(id === undefined ? {} : { id }),
        label,
        coords: focused.world,
    });
    const own = named(promptPinLabel(focused));
    const base = withoutLongTexts(own.label) !== undefined && fits(own) ? own : named(LONG_PIN);
    const context = withoutLongTexts(focused.context);
    const holds = withoutLongTexts(focused.holds);
    const withContext = { ...base, ...(context ? { context } : {}) };
    const full = { ...withContext, ...(holds ? { holds } : {}) };
    const pin = [full, withContext].find(fits) ?? base;
    const links = fitList(
        (focused.links ?? []).filter(l => !isLongText(l.label) && isSendableId(l.to)),
        PROMPT_LIMITS.focusedPin - promptJson(pin).length - '"links":,'.length,
    ).kept;
    return { ...pin, ...(links.length > 0 ? { links } : {}) };
}

/* The game itself: its title, and the variant's label when the shuffled note names it. */
function gameData(p: SystemPromptParams) {
    const { manifest, state, pack } = p;
    const shuffled = variantShuffling(state, pack?.catalogue) === 'shuffled';
    const variant = shuffled
        ? pack?.catalogue.variants?.find(v => v.id === state.variant)?.label
        : undefined;
    return {
        title: boundedName(manifest.title) ?? 'a game whose title is too long to send',
        ...(variant === undefined
            ? {}
            : { variant: boundedName(variant) ?? 'a variant whose name is too long to send' }),
    };
}

/* SPOILERS-15: curated notes only at levels 2 and 3, and never a part naming something unseen (#1422) */
function hintsForLevel(scope: SpoilerScope, hints: FilteredHint[]): FilteredHint[] {
    return hints.flatMap(h => hintForLevel(scope, h) ?? []);
}

/* The sections a question may do without, when the whole is over its limit (CHAT-24). */
export interface Droppable {
    notesElsewhere: OtherNote[];
    landmarks: PromptLandmark[];
    curated: unknown[];
    reference: PromptEntry[];
}

/* A section with Mabel's own line over it, or nothing. */
const titled = (name: string, says: string, value: unknown): string[] => [
    ``,
    `${name} (${says}):`,
    ...dataSection(name, promptJson(value)),
];

const leftOut = (n: number) => (n > 0 ? `; ${n} more left out: over the size limit` : '');

/* The parts nothing displaces: the rules, then the game, the moment, the tapped pin, the guide's
 * step and the room. */
function lastingSections(p: SystemPromptParams, liveState: string): string[] {
    const layers = p.manifest.locations[p.state.locationId]?.map?.layers ?? [];
    const focused = p.focusedLandmark && pinAsShownOnMap(p.focusedLandmark, layers, p);
    const guide = guideSection(p);
    const room = roomSection(p);
    return [
        DATA_RULE,
        ``,
        `GAME:`,
        ...dataSection('GAME', promptJson(gameData(p))),
        ``,
        `LIVE_STATE:`,
        ...dataSection('LIVE_STATE', liveState),
        ...(focused
            ? titled('FOCUSED_PIN', 'the pin the player tapped', focusedPinData(focused))
            : []),
        ...(room
            ? titled(
                  'ROOM',
                  'the things to use in the room the player stands in, nearest first, as they are now',
                  room,
              )
            : []),
        ...(guide
            ? titled('GUIDE', "the guide's step the player is on, and those beside it", guide)
            : []),
    ];
}

/* A section some of which is over the limit says so, also when nothing of it is left. */
function droppable(name: string, says: string, { sent, over }: { sent: unknown[]; over: number }) {
    if (sent.length > 0) return titled(name, `${says}${leftOut(over)}`, sent);
    return over > 0 ? [``, `${name}: ${over} left out: over the size limit.`] : [];
}

/* how many of each there were before any limit */
type Totals = Record<keyof Droppable, number>;

function droppableSections(p: SystemPromptParams, d: Droppable, totals: Totals): string[] {
    const of = (key: keyof Droppable) => ({ sent: d[key], over: totals[key] - d[key].length });
    const shuffled = variantShuffling(p.state, p.pack?.catalogue) === 'shuffled';
    return [
        ...droppable(
            'REF',
            "the entries of the game's Ref this question is about",
            of('reference'),
        ),
        ...droppable(
            'MAP_LANDMARKS',
            'the pins on this map you may route to, nearest first',
            of('landmarks'),
        ),
        ...droppable(
            'PLAYER_BREADCRUMB_NOTES_ELSEWHERE',
            'personal notes dropped by the player in other areas',
            of('notesElsewhere'),
        ),
        ...droppable(
            'CURATED_AREA_NOTES',
            'supplemental reference if relevant to the question',
            of('curated'),
        ),
        ...(shuffled
            ? [
                  ``,
                  `SHUFFLED_ITEMS_NOTE: the game is played in a variant whose item locations are shuffled (GAME's "variant"), so explain how to physically reach a spot without assuming what's there in the original game.`,
              ]
            : []),
    ];
}

/* What goes of the droppable sections: each within its own limit, then as much as the whole has
 * room for, given up in this order: notes elsewhere, the farthest pins, curated notes, Ref. */
export function withinWhole(fits: (d: Droppable) => boolean, d: Droppable): Droppable {
    if (fits(d)) return d;
    let left: Droppable = { ...d, notesElsewhere: [] };
    while (!fits(left) && left.landmarks.length > 0)
        left = { ...left, landmarks: left.landmarks.slice(0, -1) };
    if (!fits(left)) left = { ...left, curated: [] };
    return fits(left) ? left : { ...left, reference: [] };
}

/** The entries the question, the tapped pin, the room and the moment point at (CHAT-17). */
const referenceFor = (p: SystemPromptParams) =>
    referenceEntries({
        ...p,
        asked: [p.question ?? '', p.focusedLandmark?.label ?? ''].join('\n'),
        roomEntries: roomThingsHere(p).shown.flatMap(t => t.kind.reference ?? []),
    });

/** The curated hints this tier and level allow, as they were written. */
function curatedFor(p: SystemPromptParams, shuffling: VariantShuffling): FilteredHint[] {
    const { manifest, hintGraph, state, maxTier } = p;
    if (!hintGraph) return [];
    const difficultyRanks = manifest.difficulties
        ? Object.fromEntries(Object.entries(manifest.difficulties).map(([k, v]) => [k, v.rank]))
        : undefined;
    const allowed = filterHintGraph(hintGraph, state, maxTier, {
        shuffled: shuffling !== 'plain',
        difficultyRanks,
        objectives: objectivesById(manifest),
    });
    return hintsForLevel(p.spoilers, allowed);
}

/* without its texts over the limit; one with none left isn't sent at all */
function shortHint(hint: FilteredHint): unknown[] {
    const tiers = Object.entries(hint.availableTiers).filter(([, text]) => !isLongText(text));
    if (tiers.length === 0 || !isSendableId(hint.id)) return [];
    return [withoutLongTexts({ ...hint, availableTiers: Object.fromEntries(tiers) })];
}

/**
 * The instructions a question goes with. Over `PROMPT_LIMITS.instructions` with everything given
 * up that may be, it is returned as it is: the caller sends nothing then (CHAT-24).
 */
export function buildSpoilerSafeSystemPrompt(given: SystemPromptParams): string {
    /* MAP-152: an actor in a cell the level keeps off the Map is not in what the model is told */
    const layers = given.manifest.locations[given.state.locationId]?.map?.layers ?? [];
    logUnnamedCells(given.state.enemies, layers);
    logUnnamedCells(given.state.npcs, layers);
    const params: SystemPromptParams = {
        ...given,
        state: stateWithDrawnActors(given.state, layers, given.spoilers.level),
    };
    const { manifest, state, pack } = params;
    const shuffling = variantShuffling(state, pack?.catalogue);
    const stage = stageObjectives(manifest, state, shuffling);
    const pins = mapLandmarksFor(
        params,
        new Set(stage.map(o => o.id)),
        pack?.catalogue.pinRules ?? [],
    );
    const notesElsewhere = addPlayerNotes(params, pins.mapLandmarks);
    const curated = curatedFor(params, shuffling);
    const reference = referenceFor(params);
    const totals: Totals = {
        notesElsewhere: notesElsewhere.length,
        landmarks: pins.mapLandmarks.length,
        curated: curated.length,
        reference: reference.entries.length + reference.over,
    };
    const lasting = lastingSections(
        params,
        promptLiveState({
            ...params,
            diffLabel: findDifficultyLabel(manifest, state.difficulty),
            stage,
            allObjectives: objectiveStatuses(objectivesById(manifest), state, shuffling),
            npcsLeftOut: pins.npcsLeftOut,
            unseenPins: pins.unseenPins,
        }),
    );
    const written = (d: Droppable) =>
        [
            ...guidanceLines(params),
            ...directiveLines(params, d.landmarks.length),
            ``,
            ...lasting,
            ...droppableSections(params, d, totals),
        ].join('\n');
    return written(
        withinWhole(d => written(d).length <= PROMPT_LIMITS.instructions, {
            notesElsewhere: fitList(notesElsewhere.flatMap(shortNote), PROMPT_LIMITS.notesElsewhere)
                .kept,
            landmarks: landmarksThatFit(params, pins.mapLandmarks),
            curated: fitList(curated.flatMap(shortHint), PROMPT_LIMITS.curatedNotes).kept,
            reference: reference.entries,
        }),
    );
}
