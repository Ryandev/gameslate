import {
    catalogueFlagRefs,
    collectReferences,
    getCounterView,
    guard,
    hintAgeFlags,
    objectivesById,
    type Catalogue,
    type GameManifest,
    type GameState,
    type HintGraph,
    type HintNode,
    type ObjectiveMeta,
    type ObjectiveView,
    type PackData,
    type SessionEvent,
} from '@mabelguide/sdk';
import { boundedActorText, findAreaName, UNLISTED_AREA } from './prompt-names.js';
import { playerWorld } from '../map/room-units.js';
import { promptJson } from './prompt-data.js';
import { omittedLine, type Counts } from './prompt-omissions.js';
import { promptFactsFor } from './prompt-spoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { counterNamedByItems } from '../widgets/inventory-spoilers.js';

/*
 * The LIVE_STATE block of the AI prompt (CHAT-08, security audit M4). Every chat request sends it
 * to the player's AI provider, so a plugin that copied game memory into its state could ship it
 * off the PC as flag keys, item ids or objective ids. The block carries only what the player's
 * installed pack data names (catalogue items and conditions, registry areas, objectives and
 * hints), shown by those names; the pack's free text (facts, actor labels) is bounded small; the
 * whole block is capped. What's left out is counted in the core's own words, never the plugin's.
 */

/**
 * The block's size, in characters. Measured 2026-12-13 over the pinned plugins' registry data
 * with 15 counters and 6 facts: 2.1-4.3 KB for three plugins holding 40% to all of their items,
 * 8.4 KB for the largest pinned plugin's whole inventory (354 items, held whole by
 * prompt-state.test.ts).
 */
export const PROMPT_STATE_MAX_CHARS = 12 * 1024;
/** the pack's facts together (real: 6 facts, the longest view text 201 characters) */
export const PROMPT_FACTS_MAX_CHARS = 2 * 1024;
/** live enemies and NPCs the prompt names (it listed 12 enemies before M4) */
export const PROMPT_ACTORS_MAX = 12;

export interface StageObjective {
    id: string;
    label: string;
    /** the registry's sentence more than the label (MISSIONS-28) */
    detail?: string;
    status: ObjectiveView;
    progress?: string;
    remaining?: number;
}

export interface PromptStateInput {
    manifest: GameManifest;
    state: GameState;
    recentEvents: readonly SessionEvent[];
    pack?: PackData;
    hintGraph: HintGraph | null;
    progressFacts?: readonly string[];
    /** the registry's label for the difficulty; undefined when it has none */
    diffLabel: string | undefined;
    stage: readonly StageObjective[];
    allObjectives: Record<string, ObjectiveView>;
    /** live NPCs the map pins left out (too many, or a label or id over the bound) */
    npcsLeftOut: number;
    /** the game's spoiler level: what it keeps back is cut before the block is built (SPOILERS-15) */
    spoilers: SpoilerScope;
    /** the map's "?" pins, left out of MAP_LANDMARKS (SPOILERS-15) */
    unseenPins: number;
}

/* The input with what the spoiler level keeps back cut out, and what it kept back counted. */
function withoutSpoilers(p: PromptStateInput): { input: PromptStateInput; keptBack: Counts } {
    const { facts, keptBack } = promptFactsFor(
        {
            flags: p.state.flags,
            allObjectives: p.allObjectives,
            stage: p.stage,
            progressFacts: p.progressFacts,
            inventoryUnread: p.state.inventoryUnread,
        },
        p.spoilers,
    );
    const { inventoryUnread: _unread, ...stateRest } = p.state;
    return {
        input: {
            ...p,
            state: {
                ...stateRest,
                flags: facts.flags,
                ...(facts.inventoryUnread ? { inventoryUnread: [...facts.inventoryUnread] } : {}),
            },
            allObjectives: facts.allObjectives,
            stage: facts.stage,
            ...(facts.progressFacts ? { progressFacts: facts.progressFacts } : {}),
        },
        keptBack:
            p.spoilers.level === 'left'
                ? {
                      ...keptBack,
                      spots: p.unseenPins,
                      counters: counterKeptBack(p.state, p.pack, p.spoilers),
                  }
                : keptBack,
    };
}

const UNREAD_INVENTORY = 'not read right now (unknown, not empty)';
const unnamedInventory = (n: number) =>
    `${n} ${n === 1 ? 'item' : 'items'} held, none named by the pack`;
const UNNAMED_EQUIPPED = "an item the pack doesn't name";
const NOT_TRACKED = 'not tracked';
/* the events the prompt lists, the latest last */
const RECENT_EVENTS = 6;

/* the flags an objective's rules read */
const objectiveFlags = (obj: ObjectiveMeta): string[] => [
    ...(obj.completedByFlags ?? []),
    ...(obj.completedBy ? collectReferences(obj.completedBy).flags : []),
];

/**
 * Flags the installed pack data reads: the catalogue's conditions, the registry's objectives and
 * hints (a hint's `age` reads `hintAgeFlags`). Pins' own conditions are left out: a done pin
 * already leaves MAP_LANDMARKS, and a map's item flags run to hundreds.
 */
export function knownFlagIds(
    catalogue: Catalogue | undefined,
    manifest: GameManifest,
    hintGraph: HintGraph | null,
): Set<string> {
    const known = new Set(catalogue ? catalogueFlagRefs(catalogue) : []);
    for (const loc of Object.values(manifest.locations)) {
        for (const obj of loc.objectives ?? []) for (const f of objectiveFlags(obj)) known.add(f);
    }
    for (const hint of hintGraph?.hints ?? []) for (const f of hintFlags(hint)) known.add(f);
    return known;
}

/* the flags a hint reads: its lists, its age and its `when` (CHAT-36) */
const hintFlags = ({ requires, excludes }: HintNode): string[] => [
    ...(requires.flags ?? []),
    ...(excludes.flags ?? []),
    ...(requires.age ? hintAgeFlags(requires.age) : []),
    ...(requires.when ? collectReferences(requires.when).flags : []),
];

/** Item names from the registry, then the catalogue. */
export function itemNames(manifest: GameManifest, catalogue: Catalogue | undefined) {
    const names = new Map((catalogue?.items ?? []).map(i => [i.id, i.label]));
    for (const [id, item] of Object.entries(manifest.items)) names.set(id, item.name);
    return names;
}

/* Counters as the player reads them, labelled by the pack's catalogue ("Wallet": "200"), so the
 * model never sees a raw number without its meaning and shared code names no game's stats. */
function readableCounters(
    state: GameState,
    pack: PackData | undefined,
    spoilers: SpoilerScope,
): Array<[string, string]> {
    return (pack?.catalogue.counters ?? []).flatMap((counter): Array<[string, string]> => {
        /* SPOILERS-37: a counter Items draws as a "?" or leaves out isn't named to the model */
        if (pack && !counterNamedByItems(spoilers, pack.catalogue, state, counter.id)) return [];
        const view = getCounterView(counter, state);
        return view ? [[counter.label, view.text]] : [];
    });
}

/* SPOILERS-41: how many counters with a value the level kept out of `readableCounters` */
function counterKeptBack(
    state: GameState,
    pack: PackData | undefined,
    spoilers: SpoilerScope,
): number {
    return (pack?.catalogue.counters ?? []).filter(
        counter =>
            getCounterView(counter, state) !== null &&
            pack &&
            !counterNamedByItems(spoilers, pack.catalogue, state, counter.id),
    ).length;
}

interface Known {
    names: ReadonlyMap<string, string>;
    flags: ReadonlySet<string>;
    objectiveIds: ReadonlySet<string>;
}

/* A recent event by the name the pack data gives it; undefined for an id it doesn't name. */
function eventLine(
    e: SessionEvent,
    manifest: GameManifest,
    { names, flags, objectiveIds }: Known,
): string | undefined {
    const named = (known: boolean) => (known ? e.key : undefined);
    const name = {
        item_gained: () => names.get(e.key),
        stage_entered: () => manifest.locations[e.key]?.name,
        flag_triggered: () => named(flags.has(e.key)),
        objective_completed: () => named(objectiveIds.has(e.key)),
        objective_failed: () => named(objectiveIds.has(e.key)),
    }[e.kind]();
    return name === undefined ? undefined : `${e.kind}:${name}`;
}

/* Takes entries in order while each fits the budget; the rest are counted. `cost` is an entry's
 * characters in the pretty-printed block (indent and separator included). */
function fill<T>(entries: readonly T[], cost: (e: T) => number, budget: { left: number }) {
    const kept: T[] = [];
    for (const e of entries) {
        const c = cost(e);
        if (c > budget.left) break;
        budget.left -= c;
        kept.push(e);
    }
    return { kept, over: entries.length - kept.length };
}

/* An entry two levels deep in `promptJson(_, 2)`: 4 more spaces on each of its lines, then ",\n".
 * Measured escaped, as the block is written (a `<` takes 6 characters). */
const ENTRY_OVERHEAD = 6;
const NESTED_INDENT = 4;
function listCost(value: unknown): number {
    const text = promptJson(value, 2);
    return text.length + NESTED_INDENT * (text.split('\n').length - 1) + ENTRY_OVERHEAD;
}
const recordCost = ([k, v]: readonly [string, unknown]) => promptJson(k).length + 2 + listCost(v);
/* a filled list's brackets over an empty one's, for each of the block's lists */
const LIST_OVERHEAD = 4;
const LISTS = 9;

/* `facts` and `enemies` are left out of the block when the state has none: undefined */
interface Lists {
    facts?: string[];
    stage: StageObjective[];
    counters: Array<[string, string]>;
    events: string[];
    inventory: string[] | string;
    /* items the pack doesn't read while it reads the rest (ITEMS-25): may be held */
    inventoryNotRead?: string[];
    flags: Array<[string, boolean]>;
    objectives: Array<[string, ObjectiveView]>;
    enemies?: string[];
}

/* the block in its key order */
function assemble(fixed: ReturnType<typeof fixedFields>, l: Lists, omitted?: string) {
    return {
        location: fixed.location,
        timeOrDifficulty: fixed.difficulty,
        ...(l.facts ? { progressFacts: l.facts } : {}),
        playerCoords: fixed.playerCoords,
        roomId: fixed.roomId,
        equipped: fixed.equipped,
        inventory: l.inventory,
        ...(l.inventoryNotRead ? { inventoryNotRead: l.inventoryNotRead } : {}),
        counters: Object.fromEntries(l.counters),
        flags: Object.fromEntries(l.flags),
        allObjectivesStatus: Object.fromEntries(l.objectives),
        stageObjectives: l.stage,
        ...(l.enemies ? { activeEnemiesInArea: l.enemies } : {}),
        recentEvents: l.events,
        ...(omitted ? { notShown: omitted } : {}),
    };
}

/* `equipped` absent means the pack doesn't track it; null means nothing is equipped */
function equippedName(state: GameState, names: ReadonlyMap<string, string>): string {
    if (state.equipped === undefined) return NOT_TRACKED;
    if (state.equipped === null) return 'None';
    return names.get(state.equipped) ?? UNNAMED_EQUIPPED;
}

/* The block's fields that aren't lists: registry names or core words, and numbers. */
/* MAP-624: the player as a world point beside the pins' coordinates; none where no room is placed */
const coordsOf = (at: { x: number; y: number; z: number } | null) =>
    at ? [at.x, at.y, at.z] : null;

function fixedFields(p: PromptStateInput, known: Known) {
    const { manifest, state } = p;
    const area = findAreaName(manifest, state.locationId, state.position);
    const equipped = equippedName(state, known.names);
    return {
        location: area ?? UNLISTED_AREA,
        difficulty: p.diffLabel,
        playerCoords: coordsOf(
            playerWorld(manifest.locations[state.locationId]?.map, state.position),
        ),
        roomId: state.position?.roomId,
        equipped,
        unnamed: {
            areas: area === undefined ? 1 : 0,
            difficulties: state.difficulty !== undefined && p.diffLabel === undefined ? 1 : 0,
            items: equipped === UNNAMED_EQUIPPED ? 1 : 0,
        },
    };
}

/* Distinct live enemy labels within the bound; the rest counted. */
function enemyLabels(state: GameState): { labels: string[]; over: number } {
    const all = [...new Set((state.enemies ?? []).map(e => e.label))];
    const fit = all.flatMap(l => boundedActorText(l) ?? []).slice(0, PROMPT_ACTORS_MAX);
    return { labels: fit, over: all.length - fit.length };
}

/* What the pack data names, before the cap, and what it doesn't name, counted. */
function namedLists(p: PromptStateInput, known: Known) {
    const inventory = p.state.inventory;
    const held = inventory?.flatMap(id => known.names.get(id) ?? []);
    /* with the whole inventory unread, its sentence already says no item is known */
    const unreadIds = inventory ? (p.state.inventoryUnread ?? []) : [];
    const notRead = unreadIds.flatMap(id => known.names.get(id) ?? []);
    const flags = Object.entries(p.state.flags).filter(([k]) => known.flags.has(k));
    const objectives = Object.entries(p.allObjectives).filter(([id]) => known.objectiveIds.has(id));
    const allEvents = p.recentEvents
        .slice(-RECENT_EVENTS)
        .map(e => eventLine(e, p.manifest, known));
    const events = allEvents.flatMap(e => e ?? []);
    return {
        /* an unread inventory, or one with nothing named, is a sentence rather than a list */
        inventory:
            held === undefined
                ? UNREAD_INVENTORY
                : held.length === 0 && inventory && inventory.length > 0
                  ? unnamedInventory(inventory.length)
                  : undefined,
        held: held ?? [],
        notRead,
        flags,
        objectives,
        events,
        unnamed: {
            flags: Object.keys(p.state.flags).length - flags.length,
            items:
                (inventory?.length ?? 0) -
                (held?.length ?? 0) +
                (unreadIds.length - notRead.length),
            objectives: Object.keys(p.allObjectives).length - objectives.length,
            events: allEvents.length - events.length,
        },
    };
}

type Named = ReturnType<typeof namedLists>;

/* Fills the lists in priority order within the budget; facts within their own bound too. */
function fillLists(p: PromptStateInput, named: Named, budget: { left: number }) {
    const facts = fill(p.progressFacts ?? [], listCost, {
        left: Math.min(PROMPT_FACTS_MAX_CHARS, budget.left),
    });
    budget.left -= facts.kept.reduce((n, f) => n + listCost(f), 0);
    const enemies = enemyLabels(p.state);
    return {
        facts,
        stage: fill(p.stage, listCost, budget),
        counters: fill(readableCounters(p.state, p.pack, p.spoilers), recordCost, budget),
        events: fill(named.events, listCost, budget),
        held: fill(named.inventory === undefined ? named.held : [], listCost, budget),
        notRead: fill(named.notRead, listCost, budget),
        flags: fill(named.flags, recordCost, budget),
        objectives: fill(named.objectives, recordCost, budget),
        enemies: { ...fill(enemies.labels, listCost, budget), boundOver: enemies.over },
    };
}

type Filled = ReturnType<typeof fillLists>;

function listsOf(p: PromptStateInput, named: Named, f: Filled): Lists {
    return {
        ...(p.progressFacts?.length ? { facts: f.facts.kept } : {}),
        stage: f.stage.kept,
        counters: f.counters.kept,
        events: f.events.kept,
        inventory: named.inventory ?? f.held.kept,
        ...(named.notRead.length ? { inventoryNotRead: f.notRead.kept } : {}),
        flags: f.flags.kept,
        objectives: f.objectives.kept,
        ...(p.state.enemies?.length ? { enemies: f.enemies.kept } : {}),
    };
}

function overLimitOf(p: PromptStateInput, f: Filled): Counts {
    return {
        facts: f.facts.over,
        items: f.held.over + f.notRead.over,
        objectives: f.stage.over + f.objectives.over,
        counters: f.counters.over,
        events: f.events.over,
        flags: f.flags.over,
        enemies: f.enemies.over + f.enemies.boundOver,
        npcs: p.npcsLeftOut,
    };
}

/* Nothing fits: every list empty and every entry counted, the longest the "not shown" line gets. */
function emptyFill(p: PromptStateInput, named: Named): Filled {
    return fillLists(p, named, { left: -1 });
}

/** The prompt's LIVE_STATE: only named data, the free text bounded, the whole block capped. */
export function promptLiveState(input: PromptStateInput): string {
    const { input: p, keptBack } = withoutSpoilers(input);
    const known: Known = {
        names: itemNames(p.manifest, p.pack?.catalogue),
        flags: knownFlagIds(p.pack?.catalogue, p.manifest, p.hintGraph),
        objectiveIds: new Set(objectivesById(p.manifest).keys()),
    };
    const fixed = fixedFields(p, known);
    const named = namedLists(p, known);
    const unnamed: Counts = { ...named.unnamed, ...fixed.unnamed };
    unnamed.items = named.unnamed.items + fixed.unnamed.items;
    const omitted = (f: Filled) =>
        omittedLine(unnamed, overLimitOf(p, f), p.pack !== undefined, keptBack);
    const block = (f: Filled) => promptJson(assemble(fixed, listsOf(p, named, f), omitted(f)), 2);
    const none = emptyFill(p, named);
    const fixedChars = block(none).length + LISTS * LIST_OVERHEAD;
    guard(
        !(fixedChars > PROMPT_STATE_MAX_CHARS),
        `The AI prompt's live state needs ${fixedChars} characters before any list, over its ${PROMPT_STATE_MAX_CHARS}`,
    );
    return block(fillLists(p, named, { left: PROMPT_STATE_MAX_CHARS - fixedChars }));
}
