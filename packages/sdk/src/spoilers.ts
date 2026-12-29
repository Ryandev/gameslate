import { z } from 'zod';
import type { Catalogue, CatalogueChip } from './catalogue/catalogue.js';
import type { MissionSection } from './catalogue/missions.js';
import type { Condition, ConditionResult, EvaluationContext } from './condition.js';
import { evaluate } from './condition.js';
import type { ReferenceEntry, Walkthrough } from './guide.js';
import { findNextStep, getReferenceEntryStatus, getStepStatus } from './guide.js';
import type { LocationMeta, MapLayer } from './registry.js';
import { getMissionReach } from './status.js';
import type { GameState } from './types.js';
import { chapterThere, walkthroughNow } from './walkthrough-now.js';

/*
 * How much of a game the app draws before the player has seen it (docs/specs/spoilers.md, design
 * rule 11): one level per game, read by every page, the map and the chat. A found thing is always
 * drawn; anything else is drawn, a "?" (`masked`) or left out (`withheld`) by the level, the pack's
 * `revealWhen`, and whether its name names something unseen.
 */

export const SPOILER_LEVELS = ['found', 'left', 'all'] as const;
export const SpoilerLevelSchema = z.enum(SPOILER_LEVELS);
export type SpoilerLevel = z.infer<typeof SpoilerLevelSchema>;

/** The dropdown's words, in its order (SPOILERS-01). */
export const SPOILER_LEVEL_LABELS: Record<SpoilerLevel, string> = {
    found: 'Only what I’ve found',
    left: 'Where to go next',
    all: 'Everything',
};

/** A game with no level chosen (SPOILERS-02). The maintainer didn't pick one: change it here. */
export const DEFAULT_SPOILER_LEVEL: SpoilerLevel = 'left';

/** Drawn as itself, as a "?" in its place, or not at all. */
export type SpoilerView = 'shown' | 'masked' | 'withheld';

export interface SpoilerFacts {
    /** the game's state of it: `met` found, `unmet` not yet, `unknown` not read, `none` nothing
     * anyone finds (a door, a person, a rule) */
    found: ConditionResult | 'none';
    /** its pack's `revealWhen`, evaluated; absent when the pack set none */
    safe?: ConditionResult;
    /** at level 2 with no reveal set, a title (quest, chapter, step, Ref entry, pin) is drawn and
     * a find (an item, a checklist row) is a "?" */
    kind: 'find' | 'title';
    /** its name names something unseen at this level (SPOILERS-07) */
    namesUnseen?: boolean;
    /** the player pressed Reveal on it (SPOILERS-13) */
    revealed?: boolean;
    /** false while no save is read (`saveReadIn`): what it can't tell is then kept back (SPOILERS-84) */
    saveRead?: boolean;
}

/** Whether the state is a save's: the title is not, and nothing else is told apart from play
 * (a load, a movie, the menu, a pause read what the save held) (SPOILERS-84). */
export function saveReadIn(state: Pick<GameState, 'phase'> | null): boolean {
    return state?.phase !== 'title';
}

/** What a level draws of one thing (SPOILERS-05, SPOILERS-06, SPOILERS-07). */
export function spoilerView(level: SpoilerLevel, f: SpoilerFacts): SpoilerView {
    if (f.found === 'met' || f.revealed === true || level === 'all') return 'shown';
    const hidden: SpoilerView = level === 'found' ? 'withheld' : 'masked';
    if (f.namesUnseen === true) return hidden;
    if (f.safe !== undefined) return f.safe === 'met' ? 'shown' : hidden;
    /* no save read: nothing says it was found, so it is no more named than one not found (SPOILERS-84) */
    if (f.saveRead === false && f.found === 'unknown') return hidden;
    /* unknown is never "not found" (fail-loud): drawn, not tracked */
    if (f.found !== 'unmet') return 'shown';
    return level === 'left' && f.kind === 'title' ? 'shown' : hidden;
}

/** The key a player's Reveal is remembered under, per game (SPOILERS-13). */
export const spoilerKey = {
    item: (id: string) => `item:${id}`,
    mission: (id: string) => `mission:${id}`,
    chapter: (id: string) => `chapter:${id}`,
    step: (id: string) => `step:${id}`,
    reference: (sectionId: string, id: string) => `ref:${sectionId}/${id}`,
    row: (setId: string, id: string) => `row:${setId}/${id}`,
    pin: (locationId: string, id: string) => `pin:${locationId}/${id}`,
    /** a pin's `context` apart from the pin (SPOILERS-19) */
    pinContext: (locationId: string, id: string) => `pin-context:${locationId}/${id}`,
    /** a pin's `holds` line apart from the pin and its context (SPOILERS-45) */
    pinHolds: (locationId: string, id: string) => `pin-holds:${locationId}/${id}`,
    layout: (id: string) => `layout:${id}`,
    set: (id: string) => `set:${id}`,
    counter: (id: string) => `counter:${id}`,
    /** an enemy in Ref's list of them (QUEST-10) */
    actor: (key: string) => `actor:${key}`,
    /** where an enemy is met, on its card (QUEST-13) */
    actorWhere: (actor: string) => `where:${actor}`,
    /** what an enemy drops, on its card (MAP-20) */
    actorDrop: (actor: string, item: string) => `drop:${actor}/${item}`,
};

/** Shortest name matched: a two-letter name ("Up") would match half the guide's sentences. */
const MIN_NAME_CHARS = 3;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* SPOILERS-27: look-alike apostrophes and quotes are one character to a name: "Kokiri’s Emerald"
 * in a Ref title names the item "Kokiri's Emerald" */
const APOSTROPHES = /[\u2018\u2019\u201A\u201B\u02BC\u02B9\u2032\u0060\u00B4\uFF07]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB\uFF02]/g;
const foldQuotes = (text: string) => text.replace(APOSTROPHES, "'").replace(DOUBLE_QUOTES, '"');

/* SPOILERS-28: a leading article is optional: "Tower of the Gods" names the chapter "The Tower
 * of the Gods". Only where two words or more follow it: "The Key" as "Key" would name every
 * "Key Items", and "The Village" every "Kakariko Village". A bare article names nothing. */
const LEADING_ARTICLE = /^(?:the|an?)\s+/iu;
/* "A" and "An" are under MIN_NAME_CHARS already */
const BARE_ARTICLE = /^the$/iu;
const withoutArticle = (name: string) => {
    const rest = name.replace(LEADING_ARTICLE, '');
    return /\s/u.test(rest) ? rest : name;
};

/**
 * Whether a text names one of `names`: a whole-word match, any case, so "Bow" names "the Fairy
 * Bow" but not "Bowser" (SPOILERS-07). Built once per set of names.
 */
export function namesMatcher(names: Iterable<string>): (text: string) => boolean {
    const usable = [...new Set([...names].map(n => withoutArticle(foldQuotes(n.trim()))))]
        .filter(n => n.length >= MIN_NAME_CHARS && !BARE_ARTICLE.test(n))
        /* longest first, so a longer name wins where one holds another */
        .sort((a, b) => b.length - a.length)
        .map(escapeRegExp);
    if (usable.length === 0) return () => false;
    /* the start or one character that isn't a letter or digit, in place of a lookbehind (BROWSER-10) */
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${usable.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
    return text => re.test(foldQuotes(text));
}

/** A Ref entry's found state: its `done` or its item; `none` for an entry nobody finds. */
export function referenceFound(
    entry: ReferenceEntry,
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult | 'none' {
    if (!entry.done && !entry.item) return 'none';
    const status = getReferenceEntryStatus(entry, state, ctx);
    if (status === 'done') return 'met';
    return status === 'not_done' ? 'unmet' : 'unknown';
}

export interface WalkthroughReach {
    chapter: (id: string) => ConditionResult;
    step: (id: string) => ConditionResult;
}

/**
 * Which chapters and steps the player has reached: done, or at or before the next step
 * (`findNextStep`). With no next step, every one is reached once any is done, and unknown while
 * none is (a title screen reads nothing). One that isn't there now (`walkthroughNow`) is unknown.
 */
export function walkthroughReach(
    all: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): WalkthroughReach {
    const walkthrough = walkthroughNow(all, state, ctx);
    const flat = walkthrough.chapters.flatMap((chapter, ci) =>
        chapter.steps.map(step => ({ ci, step, status: getStepStatus(step, state, ctx) })),
    );
    const anyDone = flat.some(s => s.status === 'done');
    const next = findNextStep(walkthrough, state, ctx);
    const nextAt = next ? flat.findIndex(s => s.step.id === next.step.id) : -1;
    const nextChapter = next ? walkthrough.chapters.findIndex(c => c.id === next.chapter.id) : -1;
    const step = (id: string): ConditionResult => {
        const at = flat.findIndex(s => s.step.id === id);
        const s = flat[at];
        if (!s) return 'unknown';
        if (s.status === 'done' || (next && at <= nextAt)) return 'met';
        if (!next) return anyDone ? 'met' : 'unknown';
        return s.status === 'untracked' ? 'unknown' : 'unmet';
    };
    const chapter = (id: string): ConditionResult => {
        const ci = walkthrough.chapters.findIndex(c => c.id === id);
        if (ci < 0) return 'unknown';
        if (!next) return anyDone ? 'met' : 'unknown';
        if (ci <= nextChapter || flat.some(s => s.ci === ci && s.status === 'done')) return 'met';
        return 'unmet';
    };
    return { chapter, step };
}

/**
 * Whether a level leaves out a whole Missions section, heading, note, quests and counts, because
 * the section's `revealWhen` doesn't hold (SPOILERS-29). Unknown is not "holds": it stays out.
 */
export function isMissionSectionWithheld(
    level: SpoilerLevel,
    of: { section: string | undefined; sections: readonly MissionSection[] | undefined },
    state: GameState,
    ctx: EvaluationContext,
): boolean {
    const { section, sections } = of;
    if (level === 'all' || section === undefined) return false;
    const reveal = sections?.find(s => s.section === section)?.revealWhen;
    return reveal !== undefined && evaluate(reveal, state, ctx) !== 'met';
}

/**
 * Whether a level holds back one of the pack's chat chips (SPOILERS-26): below level 3 a chip with
 * a `revealWhen` waits for it to hold. Unknown is not "holds": it stays back. Its `when` is
 * `getActiveChips`' to check.
 */
export function isChipWithheld(
    level: SpoilerLevel,
    chip: Pick<CatalogueChip, 'revealWhen'>,
    state: GameState,
    ctx: EvaluationContext = {},
): boolean {
    if (level === 'all' || chip.revealWhen === undefined) return false;
    return evaluate(chip.revealWhen, state, ctx) !== 'met';
}

/**
 * Whether a level leaves a map floor out of the Map's floor list (SPOILERS-36): below level 3 a
 * floor with a `revealWhen` waits for it to hold. Unknown is not "holds": it stays out.
 */
export function isFloorWithheld(
    level: SpoilerLevel,
    floor: Pick<MapLayer, 'revealWhen'>,
    state: GameState,
    ctx: EvaluationContext = {},
): boolean {
    if (level === 'all' || floor.revealWhen === undefined) return false;
    return evaluate(floor.revealWhen, state, ctx) !== 'met';
}

export interface UnseenInput {
    catalogue: Catalogue;
    state: GameState;
    ctx: EvaluationContext;
    level: SpoilerLevel;
    isRevealed: (key: string) => boolean;
    /** names of the areas the player hasn't been to */
    unvisitedAreas: readonly string[];
}

const safeOf = (c: Condition | undefined, state: GameState, ctx: EvaluationContext) =>
    c ? evaluate(c, state, ctx) : undefined;

/**
 * The names a level keeps back (SPOILERS-07): items, quests, chapters and Ref entries it doesn't
 * draw by their own facts, and the areas not visited. A name in a text makes that text unseen
 * too. Empty at level 3.
 */
export function unseenNames(p: UnseenInput): string[] {
    const { catalogue: cat, state, ctx, level } = p;
    if (level === 'all') return [];
    const unseen = (key: string, facts: SpoilerFacts) =>
        spoilerView(level, {
            ...facts,
            revealed: p.isRevealed(key),
            saveRead: saveReadIn(state),
        }) !== 'shown';
    const reachOf = (r: string): ConditionResult =>
        r === 'reached' ? 'met' : r === 'ahead' ? 'unmet' : 'unknown';
    return [
        ...cat.items
            .filter(i =>
                unseen(spoilerKey.item(i.id), {
                    found: evaluate({ has: i.id }, state, ctx),
                    safe: safeOf(i.revealWhen, state, ctx),
                    kind: 'find',
                }),
            )
            .map(i => i.label),
        ...cat.missions
            .filter(
                m =>
                    isMissionSectionWithheld(
                        level,
                        { section: m.section, sections: cat.missionSections },
                        state,
                        ctx,
                    ) ||
                    unseen(spoilerKey.mission(m.id), {
                        found: reachOf(getMissionReach(m, state, ctx)),
                        safe: safeOf(m.revealWhen, state, ctx),
                        kind: 'title',
                    }),
            )
            .map(m => m.title),
        ...(cat.walkthrough ? unseenChapters(cat.walkthrough, state, ctx, unseen) : []),
        ...cat.reference.flatMap(sec =>
            sec.entries
                .filter(e =>
                    unseen(spoilerKey.reference(sec.id, e.id), {
                        found: referenceFound(e, state, ctx),
                        safe: safeOf(e.revealWhen, state, ctx),
                        kind: 'title',
                    }),
                )
                .map(e => e.title),
        ),
        /* SPOILERS-29: a section left out keeps its heading back too */
        ...[...new Set(cat.missions.flatMap(m => (m.section ? [m.section] : [])))].filter(s =>
            isMissionSectionWithheld(
                level,
                { section: s, sections: cat.missionSections },
                state,
                ctx,
            ),
        ),
        ...p.unvisitedAreas,
    ];
}

/**
 * The chapter titles kept back. One left out by its `when` is another story's: not reached, unless
 * a chapter that is there says the same title (MISSIONS-71).
 */
function unseenChapters(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
    unseen: (key: string, facts: SpoilerFacts) => boolean,
): string[] {
    const reach = walkthroughReach(walkthrough, state, ctx);
    const chapters = walkthrough.chapters.map(c => {
        const there = chapterThere(c, state, ctx);
        const isUnseen = unseen(spoilerKey.chapter(c.id), {
            found: there === 'met' ? reach.chapter(c.id) : there,
            safe: safeOf(c.revealWhen, state, ctx),
            kind: 'title',
        });
        return { title: c.title, isThere: there === 'met', isUnseen };
    });
    const said = new Set(chapters.filter(c => c.isThere && !c.isUnseen).map(c => c.title));
    return chapters.filter(c => c.isUnseen && (c.isThere || !said.has(c.title))).map(c => c.title);
}

interface Gated {
    key: string;
    name: string;
    gate: Condition;
}

interface Drawn {
    key: string;
    text: string;
    /** the reveals it is drawn under (its own, its chapter's); none = always drawn */
    gates: Condition[];
}

/** A Ref entry's name: its title before the first comma ("Snacker, the shark" is "Snacker"). */
export const entryName = (title: string): string => title.split(',')[0]?.trim() ?? title;

/* Every name the pack gates with a `revealWhen`, keyed as its drawn text is. */
function gatedNames(cat: Catalogue, entryNames: boolean): Gated[] {
    const of = (key: string, name: string, gate: Condition | undefined): Gated[] =>
        gate ? [{ key, name, gate }] : [];
    const chapters = cat.walkthrough?.chapters ?? [];
    /* SPOILERS-29: a section's reveal gates its heading, and a quest in it that has none of its own */
    const sectionReveal = new Map((cat.missionSections ?? []).map(s => [s.section, s.revealWhen]));
    return [
        ...cat.items.flatMap(i => of(`item ${i.id}`, i.label, i.revealWhen)),
        ...(cat.missionSections ?? []).flatMap(s =>
            of(`mission section ${s.section}`, s.section, s.revealWhen),
        ),
        ...cat.missions.flatMap(m =>
            of(
                `mission ${m.id}`,
                m.title,
                m.revealWhen ??
                    (m.section === undefined ? undefined : sectionReveal.get(m.section)),
            ),
        ),
        ...chapters.flatMap(c => [
            ...of(`chapter ${c.id}`, c.title, c.revealWhen),
            ...c.steps.flatMap(s => of(`step ${s.id}`, s.title, s.revealWhen)),
        ]),
        ...[...cat.reference.flatMap(sec => sec.entries), ...(cat.itemGuide ?? [])].flatMap(e => [
            ...of(`reference ${e.id}`, e.title, e.revealWhen),
            /* SPOILERS-35: "Snacker, the shark of the bay" holds the name "Snacker" */
            ...(entryNames ? of(`reference ${e.id}`, entryName(e.title), e.revealWhen) : []),
        ]),
        /* ITEMS-64: a set whose names are safe gates none */
        ...cat.collectibles
            .filter(set => set.namesSafe !== true)
            .flatMap(set =>
                (set.entries ?? []).flatMap(e =>
                    of(`collectible ${set.id}/${e.id}`, e.name, e.revealWhen),
                ),
            ),
    ];
}

const gate = (c: Condition | undefined): Condition[] => (c ? [c] : []);

/* a chapter's and a step's title: drawn only in its own story (MISSIONS-71), under its reveals */
function walkthroughTexts(walkthrough: Walkthrough | undefined): Drawn[] {
    const drawn = (key: string, text: string, ...gates: Array<Condition | undefined>) => {
        return { key, text, gates: gates.flatMap(gate) };
    };
    return (walkthrough?.chapters ?? []).flatMap(c => [
        drawn(`chapter ${c.id}`, c.title, c.when, c.revealWhen),
        ...c.steps.map(s =>
            drawn(`step ${s.id}`, s.title, c.when, c.revealWhen, s.when, s.revealWhen),
        ),
    ]);
}

/* Text a pack's pages draw by name, each with the reveals it is drawn under. */
function drawnTexts(cat: Catalogue): Drawn[] {
    /* a section's heading and note are drawn over its quests whatever they gate, under the
     * section's own reveal (SPOILERS-29) */
    const sections = [...new Set(cat.missions.flatMap(m => (m.section ? [m.section] : [])))];
    const entries = new Map((cat.missionSections ?? []).map(s => [s.section, s]));
    const sectionGates = (section: string | undefined) =>
        section === undefined ? [] : gate(entries.get(section)?.revealWhen);
    const noteTexts = (note: string | undefined) => (note === undefined ? [] : [note]);
    return [
        ...sections.flatMap(section =>
            [section, ...noteTexts(entries.get(section)?.note)].map(text => ({
                key: `mission section ${section}`,
                text,
                gates: sectionGates(section),
            })),
        ),
        /* SPOILERS-38: a quest's title and its lines (detail, where, needs) share its reveals */
        ...cat.missions.flatMap(m =>
            [m.title, ...[m.detail, m.where, m.location, m.needsText].flatMap(t => t ?? [])].map(
                text => ({
                    key: `mission ${m.id}`,
                    text,
                    gates: [...sectionGates(m.section), ...gate(m.revealWhen)],
                }),
            ),
        ),
        ...walkthroughTexts(cat.walkthrough),
        ...cat.reference.flatMap(sec => [
            ...[sec.title, ...(sec.intro ? [sec.intro] : [])].map(text => ({
                key: `reference section ${sec.id}`,
                text,
                gates: [],
            })),
            ...sec.entries.flatMap(e =>
                [e.title, ...(e.summary ? [e.summary] : [])].map(text => ({
                    key: `reference ${e.id}`,
                    text,
                    gates: gate(e.revealWhen),
                })),
            ),
        ]),
        /* a chip is offered only while its `when` holds, and below level 3 its `revealWhen` */
        ...cat.chips.flatMap(c =>
            [c.label, c.prompt].map(text => ({
                key: `chip ${c.id}`,
                text,
                gates: [...gate(c.when), ...gate(c.revealWhen)],
            })),
        ),
        ...cat.collectibles.map(s => ({
            key: `collectibles ${s.id}`,
            text: s.title,
            gates: gate(s.revealWhen),
        })),
        /* SPOILERS-38: a counter's card is drawn under its own reveal, its set's, or its rows': a
         * counter that none of them gates, or no row lists, is flagged (the prompt names it) */
        ...cat.counters.map(c => {
            const own = c.revealWhen ?? cat.collectibles.find(s => s.counter === c.id)?.revealWhen;
            const rows = cat.inventoryLayouts.filter(
                l => l.kind === 'counters' && l.counters.includes(c.id),
            );
            const viaRows =
                rows.length > 0 && rows.every(l => l.revealWhen)
                    ? rows.flatMap(l => gate(l.revealWhen))
                    : [];
            return { key: `counter ${c.id}`, text: c.label, gates: own ? [own] : viaRows };
        }),
        ...cat.inventoryLayouts.map(l => ({
            key: `layout ${l.id}`,
            text: l.title,
            gates: gate(l.revealWhen),
        })),
    ];
}

const sameCondition = (a: Condition, b: Condition) => JSON.stringify(a) === JSON.stringify(b);

export interface SpoilerProblemsOptions {
    /** also check each gated Ref entry's name, its title before the comma, not only the whole
     * title (SPOILERS-35) */
    entryNames?: boolean;
    /** names the pack draws anyway (a label, a counter, a mission title): never reported, however
     * a gated entry holds them. Whole names, any case (SPOILERS-35) */
    allowedNames?: readonly string[];
}

/**
 * Text a pack draws that names a thing it gates, where the text isn't drawn under that thing's
 * own `revealWhen` (SPOILERS-17). A plugin's pack test asserts it's empty, so no always-drawn
 * title or chip gives away what a reveal keeps back.
 */
export function spoilerProblems(cat: Catalogue, options: SpoilerProblemsOptions = {}): string[] {
    const allowed = new Set(
        (options.allowedNames ?? []).map(n => foldQuotes(n.trim()).toLowerCase()),
    );
    const gated = gatedNames(cat, options.entryNames === true).filter(
        g => !allowed.has(foldQuotes(g.name.trim()).toLowerCase()),
    );
    return drawnTexts(cat).flatMap(d =>
        gated
            .filter(g => g.key !== d.key && !d.gates.some(c => sameCondition(c, g.gate)))
            .filter(g => namesMatcher([g.name])(d.text))
            .map(g => `${d.key}: "${d.text}" names ${g.key} ("${g.name}"), which revealWhen gates`),
    );
}

/**
 * The locations whose `reachedWhen` the save meets: areas the player has been to though this
 * device never watched them (SPOILERS-46). Only `met` counts: an unmet or unknown condition
 * reaches nothing, so an unread flag keeps an area's name back.
 */
export function reachedAreas(
    locations: Readonly<Record<string, Pick<LocationMeta, 'reachedWhen'>>>,
    state: GameState,
    ctx: EvaluationContext,
): string[] {
    return Object.entries(locations)
        .filter(
            ([, loc]) =>
                loc.reachedWhen !== undefined && evaluate(loc.reachedWhen, state, ctx) === 'met',
        )
        .map(([id]) => id);
}
