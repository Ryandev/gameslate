import { z } from 'zod';
import {
    actorFilterDeclarationProblems,
    ActorFiltersSchema,
    type ActorFilter,
} from './catalogue/actor-filters.js';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import type { Condition, EvaluationContext } from './condition.js';
import { PackConditionSchema, evaluate } from './condition.js';
import { entryFactProblems, RewardSchema } from './facts.js';
import { PadIdSchema } from './pads/index.js';
import { padProblems, ReferenceRowSchema, rowNeedRefs, rowRevealSites } from './ref-pad.js';
import { rowPinOrderProblems, rowPinSites, RowPinsSchema } from './row-pins.js';
import type { GameState } from './types.js';
import { walkthroughNow } from './walkthrough-now.js';

/*
 * The guide half of a catalogue: the Reference (items, secrets, rules, songs) and the
 * Walkthrough (chapters of short steps), each crossed off from the save
 * (docs/reference-and-walkthrough.md). Text is the pack's own words: no game text
 * (.claude/rules/data-licensing.md).
 */

export const ReferenceEntrySchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        badge: z.string().optional(),
        /** a catalogue item: the row shows its icon, and owning it is the row's done state */
        item: Id.optional(),
        /** a picture for an entry that isn't a catalogue item (Gold Skulltulas, Pieces of Heart):
         * an icon id the player's assets build, the kind an item's or counter's `icon` names,
         * drawn where an `item`'s picture is. With `item` too, the item's picture wins (QUEST-08,
         * sdk 0.5.18) */
        icon: z.string().min(1).optional(),
        /** crosses the row off (a secret found); overrides owning `item` */
        done: PackConditionSchema.optional(),
        /** one line always shown; with it, `notes`, `rows` and `needs` open only on tap */
        summary: z.string().optional(),
        /** e.g. ocarina note glyphs: up/down/left/right/a */
        sequence: z.array(z.string()).optional(),
        notes: z.array(z.string()).optional(),
        /** where to get it: the detail's labelled Where line (ITEMS-34, QUEST-07) */
        where: z.string().min(1).optional(),
        /** the words of the item's "Dropped by" line while no enemy can be named: the enemy notes
         * aren't built, can't be read, or none of those that drop it is met yet (QUEST-101, ITEMS-93,
         * sdk 0.47.0) */
        droppedBy: z.string().min(1).max(200).optional(),
        /** what it takes besides the items in `needs`, a sentence: on the Needs line before them
         * ("Bombs, the Boomerang or the Hookshot for some") (sdk 0.5.16) */
        needsText: z.string().min(1).optional(),
        /** what getting it gives beyond the thing itself, a sentence or tiers: the Reward line
         * (ITEMS-35, sdk 0.5.16) */
        reward: RewardSchema.optional(),
        /** what it's for, one use a bullet, under the Where, Needs and Reward lines */
        uses: z.array(z.string().min(1)).min(1).optional(),
        rows: z.array(ReferenceRowSchema).optional(),
        /** the area it lives in, a few words: all a nudge says of a held-back entry, beside its
         * silhouette (REFMAN-13, REFMAN-15) */
        area: z.string().min(1).max(40).optional(),
        /** the pad the rows' `buttons` are on: drawn first, a line to each use (PADREF-12) */
        pad: PadIdSchema.optional(),
        /** items needed first, shown on the Needs line with their icons and owned state */
        needs: z.array(Id).optional(),
        /** the map pin to show (on the map of `locationId`) */
        pinId: z.string().min(1).optional(),
        locationId: z.string().min(1).optional(),
        /** in place of `pinId`, for a thing had in more than one place: the first whose `when`
         * holds is shown, and none when none does (ITEMS-91, sdk 0.46.0) */
        pins: RowPinsSchema.optional(),
        /** a "?" at spoiler level 2 and left out at level 1 until this holds (SPOILERS-06,
         * SPOILERS-11); absent = an entry nobody finds is shown */
        revealWhen: PackConditionSchema.optional(),
        /** the choices of the section's `filters` it belongs to, by filter id (QUEST-60):
         * `{ kind: ['boss'], area: ['a'] }`; checked against the section's own filters */
        filters: z.record(Id, z.array(Id).min(1).max(20)).optional(),
        /** the entry is drawn only while this holds; unmet it is left out, unknown it is drawn
         * (QUEST-40, QUEST-41) */
        when: PackConditionSchema.optional(),
    })
    .strict();
export type ReferenceEntry = z.infer<typeof ReferenceEntrySchema>;

/** What is wrong with a section's filters and the entries' picks of them (QUEST-61). */
function referenceFilterProblems(
    filters: readonly ActorFilter[] | undefined,
    entries: readonly ReferenceEntry[],
): string[] {
    const choices = new Map((filters ?? []).map(f => [f.id, new Set(f.choices.map(c => c.id))]));
    return [
        ...actorFilterDeclarationProblems(filters),
        ...entries.flatMap(e =>
            Object.entries(e.filters ?? {}).flatMap(([filterId, chosen]) => {
                const offered = choices.get(filterId);
                if (offered === undefined) return [`entry ${e.id}: unknown filter "${filterId}"`];
                return chosen
                    .filter(c => !offered.has(c))
                    .map(c => `entry ${e.id}: filter ${filterId} has no choice "${c}"`);
            }),
        ),
    ];
}

export const ReferenceSectionSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        badge: z.string().optional(),
        defaultOpen: z.boolean().optional(),
        /** a line under the heading: how the section works, what to look for */
        intro: z.string().optional(),
        /** drawn as a grid of its entries' pictures, as a game's quest screen draws them, a tap
         * opening the entry; every entry then names its `item` or its `icon` */
        slots: z
            .object({ columns: z.number().int().min(1).max(12) })
            .strict()
            .optional(),
        /** chips and a search box above the rows, as on the enemy list (QUEST-60) */
        filters: ActorFiltersSchema.optional(),
        /** the whole section is drawn only while this holds (QUEST-40, QUEST-41) */
        when: PackConditionSchema.optional(),
        /** the pad of every entry that names none (PADREF-12) */
        pad: PadIdSchema.optional(),
        entries: z.array(ReferenceEntrySchema).min(1),
    })
    .strict()
    .superRefine((section, ctx) => {
        for (const message of referenceFilterProblems(section.filters, section.entries))
            ctx.addIssue({ code: 'custom', path: ['filters'], message });
        if (!section.slots) return;
        if (section.filters)
            ctx.addIssue({
                code: 'custom',
                path: ['filters'],
                message: 'a slot section keeps every slot in its place, so it takes no filters',
            });
        section.entries.forEach((e, i) => {
            if (e.item === undefined && e.icon === undefined)
                ctx.addIssue({
                    code: 'custom',
                    path: ['entries', i, 'item'],
                    message: `a slot section's entry needs an item or an icon for its picture (${e.id})`,
                });
        });
    });
export type ReferenceSection = z.infer<typeof ReferenceSectionSchema>;

/** What a step is about, drawn in front of its picture (MISSIONS-43): an actor of the pack's
 * actor notes, an item of its catalogue, or one of the pack's own icons (a person who is neither),
 * one kind to an entry. */
export const StepShowSchema = z.union([
    z.object({ actor: Id }).strict(),
    z.object({ item: Id }).strict(),
    z.object({ icon: z.string().min(1) }).strict(),
]);
export type StepShow = z.infer<typeof StepShowSchema>;

export const WalkthroughStepSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        /** what to do, in a sentence or two; shown on tap */
        text: z.string().min(1),
        /** absent: nothing in the save says it's done, so it reads "not tracked" */
        done: PackConditionSchema.optional(),
        needs: z.array(Id).optional(),
        pinId: z.string().min(1).optional(),
        locationId: z.string().min(1).optional(),
        /** its title is safe to show before it's reached once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** who or what it is about, one or two pictures the pack already has (MISSIONS-43, sdk 0.45.0) */
        shows: z.array(StepShowSchema).min(1).max(2).optional(),
        /** which story of the game it belongs to: it is there only while this holds, and not while it
         * can't be read (MISSIONS-67, `walkthroughNow`) */
        when: PackConditionSchema.optional(),
    })
    .strict();
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;

export const WalkthroughChapterSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        locationId: z.string().min(1).optional(),
        /** an errand the player may leave: the next step is taken from another chapter while any
         * has a step to do, and from this one only after (MISSIONS-36, sdk 0.37.0) */
        optional: z.boolean().optional(),
        /** its title is safe to show before it's reached once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** which story of the game it belongs to: it is there only while this holds, and not while it
         * can't be read (MISSIONS-67, `walkthroughNow`) */
        when: PackConditionSchema.optional(),
        steps: z.array(WalkthroughStepSchema).min(1),
    })
    .strict();
export type WalkthroughChapter = z.infer<typeof WalkthroughChapterSchema>;

export const WalkthroughSchema = z
    .object({ chapters: z.array(WalkthroughChapterSchema).min(1) })
    .strict();
export type Walkthrough = z.infer<typeof WalkthroughSchema>;

export type GuideStatus = 'done' | 'not_done' | 'untracked';

function statusOf(
    cond: Condition | undefined,
    state: GameState,
    ctx: EvaluationContext,
): GuideStatus {
    if (!cond) return 'untracked';
    const result = evaluate(cond, state, ctx);
    if (result === 'met') return 'done';
    return result === 'unmet' ? 'not_done' : 'untracked';
}

/** A reference row: done by its own condition, else by owning its item; neither = untracked. */
export function getReferenceEntryStatus(
    entry: ReferenceEntry,
    state: GameState,
    ctx: EvaluationContext,
): GuideStatus {
    return statusOf(entry.done ?? (entry.item ? { has: entry.item } : undefined), state, ctx);
}

export function getStepStatus(
    step: WalkthroughStep,
    state: GameState,
    ctx: EvaluationContext,
): GuideStatus {
    return statusOf(step.done, state, ctx);
}

/** Done when every tracked step is; a chapter with no tracked step is untracked. */
export function getChapterStatus(
    chapter: WalkthroughChapter,
    state: GameState,
    ctx: EvaluationContext,
): GuideStatus {
    const tracked = chapter.steps
        .map(s => getStepStatus(s, state, ctx))
        .filter(s => s !== 'untracked');
    if (tracked.length === 0) return 'untracked';
    return tracked.every(s => s === 'done') ? 'done' : 'not_done';
}

export interface NextStep {
    chapter: WalkthroughChapter;
    step: WalkthroughStep;
    /** false: the save can't show when this step is done (a final boss the game never saves) */
    tracked: boolean;
    /**
     * MISSIONS-37: steps the game doesn't record that sit between the furthest step done and this
     * one, in the walkthrough's order. The order of next steps doesn't change; this says what it
     * went past.
     */
    passedOver: WalkthroughStep[];
}

/* A chapter is behind the player once its last tracked step (its boss, its milestone) is done. */
function chapterBehind(chapter: WalkthroughChapter, state: GameState, ctx: EvaluationContext) {
    const tracked = chapter.steps
        .map(s => getStepStatus(s, state, ctx))
        .filter(s => s !== 'untracked');
    return tracked.length > 0 && tracked[tracked.length - 1] === 'done';
}

/**
 * The first step the save says isn't done, in the first chapter the player hasn't put behind
 * them. A chapter is behind once its last tracked step is done: the story has moved past
 * anything earlier in it even when the save no longer shows it (a burnt shield, an item swapped
 * for its upgrade), and one early item from a later chapter doesn't make the chapter behind.
 * Chapters done out of order (one temple before another) leave the earlier one still to do.
 * An `optional` chapter is passed over while any other chapter has a step to do, tracked or
 * untracked (MISSIONS-36).
 * Untracked steps are passed over while a tracked one is open: nothing says the player still has
 * them to do. With none open, the first step with no done condition after the furthest one done
 * (the game's last fights, which it never saves), marked untracked. null: nothing left after that either.
 * Only what is there now is asked (`walkthroughNow`, MISSIONS-68).
 */
export function findNextStep(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): NextStep | null {
    const now = walkthroughNow(walkthrough, state, ctx);
    const found = pickNextStep(now, state, ctx);
    return found ? { ...found, passedOver: passedOverBefore(now, state, ctx, found) } : null;
}

type NextPick = Omit<NextStep, 'passedOver'>;

function pickNextStep(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): NextPick | null {
    const tracked = (optional: boolean): NextPick | null => {
        for (const chapter of walkthrough.chapters) {
            if ((chapter.optional === true) !== optional) continue;
            if (chapterBehind(chapter, state, ctx)) continue;
            const step = chapter.steps.find(s => getStepStatus(s, state, ctx) === 'not_done');
            if (step) return { chapter, step, tracked: true };
        }
        return null;
    };
    /* MISSIONS-36: a tracked step, then an untracked one, in a chapter that is not optional; then
     * the same in the optional ones */
    return (
        tracked(false) ??
        firstUntrackedAfterFurthestDone(walkthrough, state, ctx, false) ??
        tracked(true) ??
        firstUntrackedAfterFurthestDone(walkthrough, state, ctx, true)
    );
}

function firstUntrackedAfterFurthestDone(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
    optional: boolean,
): NextPick | null {
    const all = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    const status = all.map(({ step }) => getStepStatus(step, state, ctx));
    const furthest = status.lastIndexOf('done');
    if (furthest < 0) return null;
    /* only a step with nothing to read: one whose flag is just unread now may be done already */
    const found = all.find(
        ({ chapter, step }, i) =>
            i > furthest && step.done === undefined && (chapter.optional === true) === optional,
    );
    return found ? { ...found, tracked: false } : null;
}

/* MISSIONS-37: unrecorded steps after the furthest done and before `next`; an optional chapter's
 * only when it holds `next`; none while nothing is done */
function passedOverBefore(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
    next: NextPick,
): WalkthroughStep[] {
    const all = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    const furthest = all.reduce(
        (at, { step }, i) => (getStepStatus(step, state, ctx) === 'done' ? i : at),
        -1,
    );
    if (furthest < 0) return [];
    const nextAt = all.findIndex(({ step }) => step === next.step);
    return all
        .filter(
            ({ chapter, step }, i) =>
                i > furthest &&
                i < nextAt &&
                step.done === undefined &&
                (chapter.optional !== true || chapter === next.chapter),
        )
        .map(({ step }) => step);
}

/** Whether a thing with this `when` is drawn now (QUEST-43, QUEST-47). A `when` leaves its thing out only when it reads unmet: no state, or unknown, draws it. */
export function belongsNow(
    when: Condition | undefined,
    state: GameState | null,
    ctx: EvaluationContext,
): boolean {
    if (!when || !state) return true;
    return evaluate(when, state, ctx) !== 'unmet';
}

/**
 * The reference as it is drawn now: a section or entry whose `when` is unmet is left out, and a
 * section left with no entry goes with them (QUEST-40, QUEST-41).
 */
export function referenceNow(
    sections: ReferenceSection[],
    state: GameState | null,
    ctx: EvaluationContext,
): ReferenceSection[] {
    return sections.flatMap(sec => {
        if (!belongsNow(sec.when, state, ctx)) return [];
        const entries = sec.entries.filter(e => belongsNow(e.when, state, ctx));
        if (entries.length === sec.entries.length) return [sec];
        return entries.length > 0 ? [{ ...sec, entries }] : [];
    });
}

type Site = [string, Condition];

/** Every condition in the guide, labelled for the pack contract check's messages. */
/** Reference sections plus the item guide, as one list for the checks every entry passes. */
export function guideSections(
    reference: ReferenceSection[],
    itemGuide: ReferenceEntry[] | undefined,
): ReferenceSection[] {
    if (!itemGuide?.length) return reference;
    return [...reference, { id: 'itemGuide', title: 'Item guide', entries: itemGuide }];
}

/* the conditions a section's filter choices hold back (QUEST-60) */
function filterChoiceSites(sec: ReferenceSection): Site[] {
    return (sec.filters ?? []).flatMap(f =>
        f.choices.flatMap((c): Site[] =>
            c.revealWhen
                ? [[`reference ${sec.id} filter ${f.id}/${c.id}.revealWhen`, c.revealWhen]]
                : [],
        ),
    );
}

/* the conditions an entry holds, rows included */
function entrySites(where: string, e: ReferenceEntry): Site[] {
    const own: Array<[string, Condition | undefined]> = [
        [`${where}.when`, e.when],
        [where, e.revealWhen],
        [`${where}.done`, e.done],
    ];
    return [
        ...own.flatMap(([w, c]): Site[] => (c ? [[w, c]] : [])),
        ...rowPinSites(where, e.pins),
        ...rowRevealSites(where, e),
    ];
}

export function guideConditionSites(
    reference: ReferenceSection[],
    walkthrough: Walkthrough | undefined,
): Site[] {
    const sites: Site[] = [];
    for (const sec of reference) {
        if (sec.when) sites.push([`reference ${sec.id}.when`, sec.when]);
        for (const e of sec.entries)
            for (const site of entrySites(`reference ${sec.id}/${e.id}`, e)) sites.push(site);
        for (const site of filterChoiceSites(sec)) sites.push(site);
    }
    for (const ch of walkthrough?.chapters ?? []) {
        if (ch.when) sites.push([`walkthrough ${ch.id}.when`, ch.when]);
        if (ch.revealWhen) sites.push([`walkthrough ${ch.id}.revealWhen`, ch.revealWhen]);
        for (const st of ch.steps) {
            if (st.when) sites.push([`walkthrough ${ch.id}/${st.id}.when`, st.when]);
            if (st.done) sites.push([`walkthrough ${ch.id}/${st.id}`, st.done]);
            if (st.revealWhen)
                sites.push([`walkthrough ${ch.id}/${st.id}.revealWhen`, st.revealWhen]);
        }
    }
    return sites;
}

/** Every item id the guide names outside conditions, with where. */
/** The items a step shows, for the pack check (MISSIONS-43). */
const stepShownItems = (step: WalkthroughStep): string[] =>
    (step.shows ?? []).flatMap(sh => ('item' in sh ? [sh.item] : []));

export function guideItemReferences(
    reference: ReferenceSection[],
    walkthrough: Walkthrough | undefined,
): [string, string][] {
    const refs: [string, string][] = [];
    for (const sec of reference) {
        for (const e of sec.entries) {
            const where = `reference ${sec.id}/${e.id}`;
            if (e.item) refs.push([`${where}.item`, e.item]);
            for (const n of e.needs ?? []) refs.push([`${where}.needs`, n]);
            for (const ref of rowNeedRefs(where, e)) refs.push(ref);
        }
    }
    for (const ch of walkthrough?.chapters ?? []) {
        for (const st of ch.steps) {
            for (const n of st.needs ?? []) refs.push([`walkthrough ${ch.id}/${st.id}.needs`, n]);
            for (const item of stepShownItems(st))
                refs.push([`walkthrough ${ch.id}/${st.id}.shows`, item]);
        }
    }
    return refs;
}

/* `pins` is the whole list, and none of it is out of reach (ITEMS-91) */
function entryPinProblems(where: string, e: ReferenceEntry): string[] {
    return [
        ...(e.pins && (e.pinId !== undefined || e.locationId !== undefined)
            ? [`${where}: gives both pins and pinId or locationId (pins is the whole list)`]
            : []),
        ...rowPinOrderProblems({ where, pins: e.pins ?? [] }),
    ];
}

/** Every guide entry's blank facts and reward tiers out of order (ITEMS-34, ITEMS-35, QUEST-07),
 * and a row's button its pad hasn't (PADREF-17). */
export function guideFactProblems(reference: ReferenceSection[]): string[] {
    return [
        ...reference.flatMap(sec =>
            sec.entries.flatMap(e => {
                const where = `reference ${sec.id}/${e.id}`;
                return [...entryFactProblems(where, e), ...entryPinProblems(where, e)];
            }),
        ),
        ...padProblems(reference),
    ];
}

/** Ids that must be unique: walkthrough chapters, and steps across the whole walkthrough. */
export function guideIdGroups(walkthrough: Walkthrough | undefined): Array<[string, string[]]> {
    const chapters = walkthrough?.chapters ?? [];
    return [
        ['walkthrough chapter', chapters.map(c => c.id)],
        ['walkthrough step', chapters.flatMap(c => c.steps.map(s => s.id))],
    ];
}
