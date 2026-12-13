import {
    getCounterView,
    objectivesById,
    type Catalogue,
    type GameManifest,
    type GameState,
    type HintGraph,
    type ObjectiveView,
    type PackData,
    type SessionEvent,
} from '@gameslate/sdk';

/*
 * The LIVE_STATE block of the AI prompt (CHAT-08, security audit M4). Every chat request sends it
 * to the player's AI provider, so a plugin that copied game memory into its state could ship it
 * off the PC as flag keys, item ids or objective ids. The block carries only what the player's
 * installed pack data names (catalogue items and conditions, registry objectives and hints),
 * shown by those names; the pack's free text (facts, actor labels) is bounded small; the whole
 * block is capped. What's left out is counted in the core's own words, never the plugin's.
 */

/**
 * The block's size, in characters. Measured 2026-12-13 over the pinned plugins' registry data
 * with 15 counters and 6 facts: 2.1-4.3 KB for Ship of Harkinian, Perfect Dark and TimeSplitters
 * 2 holding 40% to all of their items, 8.4 KB for Paper Mario holding all 354 of its items (the largest real
 * inventory, held whole by prompt-state.test.ts).
 */
export const PROMPT_STATE_MAX_CHARS = 12 * 1024;
/** the pack's facts together (real: 6 facts, the longest view text 201 characters) */
export const PROMPT_FACTS_MAX_CHARS = 2 * 1024;
/** live enemies and NPCs the prompt names (it listed 12 enemies before M4) */
export const PROMPT_ACTORS_MAX = 12;
/** an actor's label or id (real labels run to about 20, "Spider Mastermind"; the longest id
 * in any real state is 39) */
export const PROMPT_ACTOR_TEXT_MAX_CHARS = 48;

export interface StageObjective {
    id: string;
    label: string;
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
    diffLabel: string | undefined;
    stage: readonly StageObjective[];
    allObjectives: Record<string, ObjectiveView>;
    /** live NPCs the map pins left out (too many, or a label or id over the bound) */
    npcsLeftOut: number;
}

const OMISSIONS = ['flags', 'items', 'objectives', 'events', 'facts', 'enemies', 'npcs'] as const;
type Omission = (typeof OMISSIONS)[number];
type Counts = Partial<Record<Omission, number>>;

const OMISSION_WORDS: Record<Omission, [string, string]> = {
    flags: ['flag', 'flags'],
    items: ['item', 'items'],
    objectives: ['objective', 'objectives'],
    events: ['recent event', 'recent events'],
    facts: ['fact', 'facts'],
    enemies: ['enemy name', 'enemy names'],
    npcs: ['character', 'characters'],
};
const UNREAD_INVENTORY = 'not read right now (unknown, not empty)';
/* the events the prompt lists, the latest last */
const RECENT_EVENTS = 6;
const UNCATALOGUED = "not in the pack's catalogue";
const OVER_LIMIT = "over the prompt's size limit";

/* "3 flags, 1 item and 2 facts" */
function countsPhrase(counts: Counts): string | undefined {
    const parts = OMISSIONS.flatMap(kind => {
        const n = counts[kind] ?? 0;
        const [one, many] = OMISSION_WORDS[kind];
        return n > 0 ? [`${n} ${n === 1 ? one : many}`] : [];
    });
    if (parts.length === 0) return undefined;
    const last = parts.pop();
    return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}

/** What the block leaves out and why, in the core's words: counts only, never plugin text. */
export function omittedLine(uncatalogued: Counts, overLimit: Counts): string | undefined {
    const lines = [
        [countsPhrase(uncatalogued), UNCATALOGUED],
        [countsPhrase(overLimit), OVER_LIMIT],
    ].flatMap(([phrase, why]) => (phrase ? [`${phrase} not shown: ${why}.`] : []));
    return lines.length > 0 ? lines.join(' ') : undefined;
}

/* the longest line `omittedLine` can write, held back from the budget before the lists fill */
const WORST_COUNT = 10 ** 6;
const WORST_COUNTS: Counts = Object.fromEntries(OMISSIONS.map(k => [k, WORST_COUNT]));
const WORST_OMITTED = omittedLine(WORST_COUNTS, WORST_COUNTS) ?? '';

/* Collects `{ flag }` conditions anywhere in the pack's data: conditions sit at many catalogue
 * sites (missions, pins, slots, guides, chips), and `flag` is a key only conditions use. */
function collectConditionFlags(value: unknown, into: Set<string>): void {
    if (Array.isArray(value)) {
        for (const v of value) collectConditionFlags(v, into);
        return;
    }
    if (typeof value !== 'object' || value === null) return;
    if ('flag' in value && typeof value.flag === 'string') into.add(value.flag);
    for (const v of Object.values(value)) collectConditionFlags(v, into);
}

/**
 * Flags the installed pack data reads: the catalogue's conditions, the registry's objectives and
 * hints (a hint's `age` reads `age_<x>` or `is_<x>`). Pins' own conditions are left out: a done
 * pin already leaves MAP_LANDMARKS, and a map's item flags run to hundreds.
 */
export function knownFlagIds(
    catalogue: Catalogue | undefined,
    manifest: GameManifest,
    hintGraph: HintGraph | null,
): Set<string> {
    const known = new Set<string>();
    collectConditionFlags(catalogue, known);
    for (const loc of Object.values(manifest.locations)) {
        for (const obj of loc.objectives ?? [])
            for (const f of obj.completedByFlags ?? []) known.add(f);
    }
    for (const hint of hintGraph?.hints ?? []) {
        for (const f of [...(hint.requires.flags ?? []), ...(hint.excludes.flags ?? [])])
            known.add(f);
        if (hint.requires.age) known.add(`age_${hint.requires.age}`).add(`is_${hint.requires.age}`);
    }
    return known;
}

/** Item names from the registry, then the catalogue. */
export function itemNames(manifest: GameManifest, catalogue: Catalogue | undefined) {
    const names = new Map((catalogue?.items ?? []).map(i => [i.id, i.label]));
    for (const [id, item] of Object.entries(manifest.items)) names.set(id, item.name);
    return names;
}

/* Counters as the player reads them, labelled by the pack's catalogue ("Wallet": "200"), so the
 * model never sees a raw number without its meaning and shared code names no game's stats. */
function readableCounters(state: GameState, pack: PackData | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    for (const counter of pack?.catalogue.counters ?? []) {
        const view = getCounterView(counter, state);
        if (view) out[counter.label] = view.text;
    }
    return out;
}

/* Recent events by the names the pack data gives them; an event about an id it doesn't name
 * is left out. */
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

interface Budget {
    left: number;
}

/* Takes entries in order while each fits the budget; the rest are counted. `cost` is an entry's
 * characters in the pretty-printed block (indent and separator included). */
function fill<T>(entries: readonly T[], cost: (e: T) => number, budget: Budget) {
    const kept: T[] = [];
    for (const e of entries) {
        const c = cost(e);
        if (c > budget.left) break;
        budget.left -= c;
        kept.push(e);
    }
    return { kept, over: entries.length - kept.length };
}

/* a list's entry, or a record's, two levels deep in `JSON.stringify(_, null, 2)`: 4 spaces of
 * indent, then ",\n" */
const ENTRY_OVERHEAD = 6;
const listCost = (e: string) => JSON.stringify(e).length + ENTRY_OVERHEAD;
const recordCost = ([k, v]: [string, unknown]) =>
    JSON.stringify(k).length + 2 + JSON.stringify(v).length + ENTRY_OVERHEAD;
/* a filled list's brackets over an empty one's */
const LIST_OVERHEAD = 4;

/* `facts` and `enemies` are left out of the block when the state has none: undefined */
interface Lists {
    facts?: string[];
    inventory: string[] | string;
    flags: Array<[string, boolean]>;
    objectives: Array<[string, ObjectiveView]>;
    enemies?: string[];
}

/* the block in its key order, with lists left empty when nothing fits */
function assemble(
    p: PromptStateInput,
    fixed: ReturnType<typeof fixedFields>,
    l: Lists,
    omitted?: string,
) {
    return {
        location: fixed.location,
        timeOrDifficulty: p.diffLabel,
        ...(l.facts ? { progressFacts: l.facts } : {}),
        playerCoords: fixed.playerCoords,
        roomId: p.state.position?.roomId,
        equipped: fixed.equipped,
        inventory: l.inventory,
        counters: fixed.counters,
        flags: Object.fromEntries(l.flags),
        allObjectivesStatus: Object.fromEntries(l.objectives),
        stageObjectives: p.stage,
        ...(l.enemies ? { activeEnemiesInArea: l.enemies } : {}),
        recentEvents: fixed.events,
        ...(omitted ? { notShown: omitted } : {}),
    };
}

interface Known {
    names: ReadonlyMap<string, string>;
    flags: ReadonlySet<string>;
    objectiveIds: ReadonlySet<string>;
}

function fixedFields(p: PromptStateInput, known: Known) {
    const { manifest, state } = p;
    const loc = manifest.locations[state.locationId];
    const events = p.recentEvents.slice(-RECENT_EVENTS).map(e => eventLine(e, manifest, known));
    const equipped = state.equipped ? known.names.get(state.equipped) : 'None';
    return {
        location: loc ? `${loc.name}${loc.act ? ` (${loc.act})` : ''}` : state.locationId,
        playerCoords: state.position
            ? [state.position.x, state.position.y, state.position.z]
            : null,
        equipped,
        counters: readableCounters(state, p.pack),
        events: events.flatMap(e => (e === undefined ? [] : [e])),
        uncatalogued: {
            events: events.filter(e => e === undefined).length,
            items: equipped === undefined ? 1 : 0,
        },
    };
}

/* Distinct live enemy labels within the bound; the rest counted. */
function enemyLabels(state: GameState): { labels: string[]; over: number } {
    const all = [...new Set((state.enemies ?? []).map(e => e.label))];
    const fit = all
        .filter(l => l.length <= PROMPT_ACTOR_TEXT_MAX_CHARS)
        .slice(0, PROMPT_ACTORS_MAX);
    return { labels: fit, over: all.length - fit.length };
}

/* What the pack data names, before the cap: an unread inventory stays a sentence. */
function namedLists(p: PromptStateInput, known: Known) {
    const held = p.state.inventory?.flatMap(id => known.names.get(id) ?? []);
    const flags = Object.entries(p.state.flags).filter(([k]) => known.flags.has(k));
    const objectives = Object.entries(p.allObjectives).filter(([id]) => known.objectiveIds.has(id));
    return {
        held,
        flags,
        objectives,
        uncatalogued: {
            flags: Object.keys(p.state.flags).length - flags.length,
            items: (p.state.inventory?.length ?? 0) - (held?.length ?? 0),
            objectives: Object.keys(p.allObjectives).length - objectives.length,
        },
    };
}

/** The prompt's LIVE_STATE: only named data, the free text bounded, the whole block capped. */
export function promptLiveState(p: PromptStateInput): string {
    const known: Known = {
        names: itemNames(p.manifest, p.pack?.catalogue),
        flags: knownFlagIds(p.pack?.catalogue, p.manifest, p.hintGraph),
        objectiveIds: new Set(objectivesById(p.manifest).keys()),
    };
    const fixed = fixedFields(p, known);
    const named = namedLists(p, known);
    const enemies = enemyLabels(p.state);
    const hasFacts = (p.progressFacts?.length ?? 0) > 0;
    const hasEnemies = (p.state.enemies?.length ?? 0) > 0;
    const block = (l: Lists, omitted?: string) =>
        JSON.stringify(assemble(p, fixed, l, omitted), null, 2);
    /* the block with every list empty and the longest omission line, then what's left for lists */
    const emptyBlock = block(
        {
            ...(hasFacts ? { facts: [] } : {}),
            inventory: named.held ? [] : UNREAD_INVENTORY,
            flags: [],
            objectives: [],
            ...(hasEnemies ? { enemies: [] } : {}),
        },
        WORST_OMITTED,
    );
    const budget = { left: PROMPT_STATE_MAX_CHARS - emptyBlock.length - 5 * LIST_OVERHEAD };
    const facts = fill(p.progressFacts ?? [], listCost, {
        left: Math.min(PROMPT_FACTS_MAX_CHARS, budget.left),
    });
    budget.left -= facts.kept.reduce((n, f) => n + listCost(f), 0);
    const inventory = fill(named.held ?? [], listCost, budget);
    const flags = fill(named.flags, recordCost, budget);
    const objectives = fill(named.objectives, recordCost, budget);
    const shownEnemies = fill(enemies.labels, listCost, budget);
    const omitted = omittedLine(
        {
            ...named.uncatalogued,
            items: named.uncatalogued.items + fixed.uncatalogued.items,
            events: fixed.uncatalogued.events,
        },
        {
            facts: facts.over,
            items: inventory.over,
            flags: flags.over,
            objectives: objectives.over,
            enemies: enemies.over + shownEnemies.over,
            npcs: p.npcsLeftOut,
        },
    );
    return block(
        {
            ...(hasFacts ? { facts: facts.kept } : {}),
            inventory: named.held ? inventory.kept : UNREAD_INVENTORY,
            flags: flags.kept,
            objectives: objectives.kept,
            ...(hasEnemies ? { enemies: shownEnemies.kept } : {}),
        },
        omitted,
    );
}
