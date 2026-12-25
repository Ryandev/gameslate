import type {
    CustomMapPin,
    FilteredHint,
    PackData,
    GameState,
    HintGraph,
    MapLandmark,
    ObjectiveMeta,
    PinCategory,
    PinDoneWord,
    PinRule,
    Position3D,
} from '@gameslate/sdk';
import { filterHintGraph } from '@gameslate/sdk';
import type { CheckNote, CheckNotes } from '../notes/checkNotes.js';
import { checkNoteTitle, findCheckNote, formatNeeds } from '../notes/checkNotes.js';
import { getLandmarkDoneState, isDonePlace } from '../ai/llm.js';
import type { SpotHintPayload } from './map-types.js';
import { autoDoneWord } from './pinDone.js';
import { promptPinLabel } from '../prompt/prompt-names.js';

/* What the map's spot card says about a pin before the player asks the AI anything. */

export interface SpotContext {
    gameState: GameState;
    hintGraph: HintGraph | null;
    diffRanks: Record<string, number> | undefined;
    /** the manifest's objectives (`objectivesById`); undefined until the manifest loads, when
     * no hint is offered (its gates can't be read) */
    objectives: ReadonlyMap<string, ObjectiveMeta> | undefined;
    manualDoneForGame: Set<string>;
    pinRules: readonly PinRule[];
    /**
     * the pack's pin categories: one may cut its pins' context short on the card. Undefined while
     * the pack is unknown (loading, or its fetch failed), so how much a category shows is too.
     */
    pinCategories: readonly PinCategory[] | undefined;
    checkNotes: CheckNotes | null;
    /** the current location's display name, when the manifest has one */
    locName: string | undefined;
    activeObjectives: ReadonlyArray<{ id: string; label: string }>;
    /** item locations randomised: curated hints don't hold */
    shuffled: boolean;
}

/* The spot card's hints are capped at tier 2: tier 3 is only ever given in chat. */
const SPOT_MAX_TIER = 2;

function objectiveLine(ctx: SpotContext, lm: MapLandmark, objectiveId: string): string {
    const label = ctx.activeObjectives.find(o => o.id === objectiveId)?.label ?? lm.label;
    const prog = ctx.gameState.objectiveProgress?.[objectiveId];
    const suffix = prog
        ? ` (${prog.current}/${prog.target} done — ${Math.max(0, prog.target - prog.current)} remaining)`
        : '';
    return `Linked to stage goal: ${label}${suffix}.`;
}

/* what the pin says of itself: what it needs, else its pack context; none when it has neither */
function ownText(ctx: SpotContext, lm: MapLandmark, needsText: string | null): string | undefined {
    if (needsText) {
        return `Needs: ${needsText}. Ask AI for how to reach it, or Mark route to highlight it.`;
    }
    return cardText(ctx.pinCategories, lm);
}

/** The fallback first-tier text for a pin no registry hint covers, by what kind of pin it is. */
function pinLine(ctx: SpotContext, lm: MapLandmark, needsText: string | null): string {
    const where = ctx.locName ?? 'this area';
    const own = ownText(ctx, lm, needsText);
    /* the pack's own line about the pin wins over the stock one for its kind (MAP-103) */
    if (lm.kind === 'enemy') {
        return (
            own ??
            `Enemy in ${where} — tap Ask AI for how to defeat ${lm.label} with your current gear, or Mark as done once cleared.`
        );
    }
    if (lm.kind === 'npc') {
        return (
            own ??
            `NPC in ${where} — tap Ask AI for ${lm.label}'s quest, schedule, or reward, or Mark route to highlight them.`
        );
    }
    if (lm.requiresObjective) {
        /* the goal's line, then what the pin itself says (MAP-46) */
        const goal = objectiveLine(ctx, lm, lm.requiresObjective);
        return own ? `${goal} ${own}` : goal;
    }
    if (own) return own;
    return `${lm.label} in ${where} — tap Mark as done once ${autoDoneWord(ctx.pinCategories, lm).toLowerCase()}, Mark route to highlight it, or Ask AI for how to reach it.`;
}

/* MAP-62: the game ticked it and it is still a place: its own text, else the state and the route */
function placeLine(
    ctx: SpotContext,
    lm: MapLandmark,
    needsText: string | null,
    label?: string,
): string {
    const word = autoDoneWord(ctx.pinCategories, lm);
    return (
        ownText(ctx, lm, needsText) ?? `${doneOpening(word, label)} Mark route to go back to it.`
    );
}

/* MAP-305: the card's heading names the pin, so its line is only the tick ("Opened."); with a
 * `label` the pin leads it ("door: opened.") */
function doneOpening(word: PinDoneWord, label?: string): string {
    return label === undefined ? `${word}.` : `${label}: ${word.toLowerCase()}.`;
}

function isGameDone(ctx: SpotContext, lm: MapLandmark): boolean {
    return getLandmarkDoneState(lm, ctx.gameState, ctx.manualDoneForGame, ctx.pinRules).auto;
}

function pinTier1(
    ctx: SpotContext,
    lm: MapLandmark,
    specific: FilteredHint | undefined,
    label?: string,
): string {
    const done = getLandmarkDoneState(lm, ctx.gameState, ctx.manualDoneForGame, ctx.pinRules);
    const place = done.auto && isDonePlace(lm, done, ctx.pinCategories);
    if (done.auto && !place) {
        const done = doneOpening(autoDoneWord(ctx.pinCategories, lm), label);
        /* MAP-192: found, so what it held (its context, as the level gives it) follows */
        const held = cardText(ctx.pinCategories, lm);
        return held ? `${done} ${held}` : done;
    }
    if (done.manual) {
        return `You marked ${lm.label} as done. Tap "Mark uncollected" below if you still need it.`;
    }
    if (specific) return specific.availableTiers[1];
    const note = findCheckNote(ctx.checkNotes, ctx.gameState.locationId, lm);
    if (place) return placeLine(ctx, lm, formatNeeds(note?.needs), label);
    return pinLine(ctx, lm, formatNeeds(note?.needs));
}

/** The spot card for a pin, or for the area itself when no pin is selected. */
export function buildSpotHint(ctx: SpotContext, lm: MapLandmark | null): SpotHintPayload {
    const matched =
        ctx.hintGraph && ctx.objectives
            ? filterHintGraph(ctx.hintGraph, ctx.gameState, SPOT_MAX_TIER, {
                  shuffled: ctx.shuffled,
                  difficultyRanks: ctx.diffRanks,
                  objectives: ctx.objectives,
              })
            : [];
    if (!lm) {
        const title = ctx.locName ?? 'Sector Hint';
        const tier1 =
            matched[0]?.availableTiers[1] ?? `Explore ${title} with your current equipment.`;
        return { title, tier1, tier2: matched[0]?.availableTiers[2], landmark: undefined };
    }
    const objectiveId = lm.requiresObjective;
    const specific = objectiveId ? matched.find(h => h.id.includes(objectiveId)) : undefined;
    const note = findCheckNote(ctx.checkNotes, ctx.gameState.locationId, lm);
    const tier1 = pinTier1(ctx, lm, specific);
    const labelled = pinTier1(ctx, lm, specific, lm.label);
    return {
        title: checkNoteTitle(lm, note),
        tier1,
        ...(labelled !== tier1 && isGameDone(ctx, lm) ? { labelled } : {}),
        tier2: specific?.availableTiers[2],
        landmark: lm,
    };
}

export interface SpotQuestion {
    title: string;
    lm: MapLandmark | undefined;
    customPin: CustomMapPin | undefined;
    locationTitle: string;
    note: CheckNote | null;
    /** where the player is now, to say where the pin is from there */
    player?: Position3D | null;
    /** the pack's world scale and compass (absent: no distances) */
    world?: PackData['world'];
}

const COMPASS = [
    'north',
    'north-east',
    'east',
    'south-east',
    'south',
    'south-west',
    'west',
    'north-west',
];
/* Height differences under this aren't worth mentioning (about a step). */
const NOTABLE_RISE_M = 1.5;

/** "about 12 m north-east of you, 3 m higher": in the game's own compass and scale. */
export function whereFromPlayer(
    player: Position3D,
    target: readonly [number, number, number],
    world: PackData['world'],
): string {
    const east = target[0] - player.x;
    const north = (target[2] - player.z) * (world.northIsPositiveZ ? 1 : -1);
    const metres = Math.hypot(east, north) / world.unitsPerMeter;
    const rise = (target[1] - player.y) / world.unitsPerMeter;
    const bearing = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
    const dir = COMPASS[Math.round(bearing / 45) % 8] ?? 'north';
    const height =
        Math.abs(rise) >= NOTABLE_RISE_M
            ? `, ${Math.round(Math.abs(rise))} m ${rise > 0 ? 'higher' : 'lower'}`
            : '';
    return metres < 2
        ? `right where you are${height}`
        : `about ${Math.round(metres)} m ${dir} of you${height}`;
}

/** The question "Ask AI" sends for a pin: tailored to notes, enemies, NPCs and known needs. */
export function spotQuestion(q: SpotQuestion): string {
    const { title, lm, customPin, locationTitle, note } = q;
    if (customPin) {
        const detail = customPin.note ? ` (${customPin.note})` : '';
        return `Regarding my personal map note "${customPin.label}"${detail} in ${locationTitle}: what item, condition, or route do I need here given my current progress?`;
    }
    if (!lm) return `What should I look for around ${title}?`;
    /* a live actor's label is the plugin's text: bounded, else core words (CHAT-08) */
    if (lm.kind === 'enemy')
        return `How do I defeat ${promptPinLabel(lm)} in ${locationTitle} using my current inventory?`;
    if (lm.kind === 'npc') {
        return `What is ${promptPinLabel(lm)}'s quest, schedule, or role here in ${locationTitle} given my current progress?`;
    }
    /* SPOILERS-45: the pin as the level gives it, so a `holds` line here is one it may say */
    const facts = [lm.context, lm.holds].filter(t => t !== undefined && t !== '').join(' ');
    if (facts) return contextQuestion(lm, facts, locationTitle, q);
    if (!note) return `How do I reach ${lm.label} from where I am right now?`;
    const needs = formatNeeds(note.needs);
    const needsHint = needs
        ? ` The game's own logic says it needs: ${needs} (assuming I can already reach this part of the area). Explain where it is and how to use those.`
        : '';
    return `How do I get the ${checkNoteTitle(lm, note)} in ${locationTitle} from where I am right now?${needsHint}`;
}

/* A pin the pack has described: ask about exactly that one, with its facts and where it is from here. */
function contextQuestion(
    lm: MapLandmark,
    context: string,
    locationTitle: string,
    q: SpotQuestion,
): string {
    const from =
        q.player && q.world ? ` It's ${whereFromPlayer(q.player, lm.world, q.world)}.` : '';
    return `How do I reach this ${lm.label} in ${locationTitle} from where I am right now?${from} The game's map data for this exact pin: ${context}`;
}

/**
 * A pin's context as its card shows it: cut to its category's `cardSentences`. A category the pack
 * doesn't declare cuts nothing (some packs' asset pins carry categories they never list). While
 * the pack is unknown, a categorised pin's context is withheld: it may be a spoiler the pack cuts.
 */
function cardContext(
    categories: readonly PinCategory[] | undefined,
    lm: MapLandmark,
): string | undefined {
    if (lm.context === undefined || lm.category === undefined) return lm.context;
    if (!categories) return undefined;
    const sentences = categories.find(c => c.id === lm.category)?.cardSentences;
    return sentences === undefined ? lm.context : firstSentences(lm.context, sentences);
}

/* SPOILERS-45: the pin's context, then its `holds` line when the level gives it (the pin reaches
 * the card as the level draws it). Like the context, a categorised pin's line waits for its pack. */
function cardText(
    categories: readonly PinCategory[] | undefined,
    lm: MapLandmark,
): string | undefined {
    const holds = lm.category !== undefined && !categories ? undefined : lm.holds;
    const text = [cardContext(categories, lm), holds].filter(t => t !== undefined && t !== '');
    return text.length > 0 ? text.join(' ') : undefined;
}

/* A sentence ends at `.`, `?` or `!` before a space or the end, so "5.5 m" stays whole. */
const SENTENCE_BREAK = /(?<=[.?!])\s+/;

function firstSentences(text: string, count: number): string {
    return text.trim().split(SENTENCE_BREAK).slice(0, count).join(' ');
}
