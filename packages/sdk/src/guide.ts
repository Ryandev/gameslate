import { actorFilterDeclarationProblems } from './catalogue/actor-filters.js';
import type { ActorFilter } from './catalogue/actor-filters-schema.js';
import type { Condition, EvaluationContext } from './condition.js';
import { evaluate } from './condition.js';
import { entryFactProblems } from './facts.js';
import { padProblems, rowNeedRefs, rowRevealSites } from './ref-pad.js';
import { rowPinOrderProblems, rowPinSites } from './row-pins.js';
import type { GameState } from './types-schema.js';
import type {
    ReferenceEntry,
    ReferenceSection,
    Walkthrough,
    WalkthroughChapter,
    WalkthroughStep,
} from './guide-schema.js';

/** What is wrong with a section's filters and the entries' picks of them (QUEST-61). */
export function referenceFilterProblems(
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
