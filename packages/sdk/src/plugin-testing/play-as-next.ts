import type { Catalogue } from '../catalogue/catalogue.js';
import { resolveNamedConditions } from '../catalogue/resolve-named-conditions.js';
import type { Condition } from '../condition.js';
import { evaluate } from '../condition.js';
import { guard } from '../guard.js';
import { findNextStep } from '../next-step.js';
import { entryName, namesMatcher } from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types.js';
import { chapterUnread, walkthroughNow } from '../walkthrough-now.js';

/*
 * For a plugin's own tests, never its `live.ts`: the walk a pack's tests play over its catalogue.
 * It plays the whole walkthrough as the Next card shows it: each step comes up in the state just
 * before it, then its `done` is made true. The Next card, the AI's facts and its question all say
 * the next step's title, its own `revealWhen` met or not, so that title may name nothing else the
 * pack still holds back. It knows only names the catalogue gates; one gated on a pin or in a file
 * an extractor writes needs a test of the pack's own, over the same walk.
 */

interface Play {
    state: GameState;
    missions: ReadonlyMap<string, Condition>;
}

/** Every plain condition in the catalogue, wherever it sits. */
function leaves(value: unknown, visit: (key: string, leaf: unknown) => void): void {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, child] of Object.entries(value)) {
        visit(key, child);
        leaves(child, visit);
    }
}

/** A new game: every flag, byte and count the pack asks about is read, and none is set. */
function newGame(cat: Catalogue): GameState {
    const flags: Record<string, boolean> = {};
    const flagSets: Record<string, number[]> = {};
    leaves(cat, (key, leaf) => {
        if (key === 'flag' && typeof leaf === 'string') flags[leaf] = false;
        if (key !== 'bit' && key !== 'byte') return;
        if (typeof leaf !== 'object' || leaf === null || !('set' in leaf && 'index' in leaf))
            return;
        const bytes = (flagSets[String(leaf.set)] ??= []);
        while (bytes.length <= Number(leaf.index)) bytes.push(0);
    });
    return {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'nowhere',
        position: null,
        inventory: [],
        objectives: {},
        flags,
        flagSets,
        counters: Object.fromEntries(cat.counters.map(c => [c.id, 0])),
    };
}

/** Sets the bit, byte or counter that `cond` reads; false when `cond` isn't one. */
function makeInNumbers(cond: Condition, want: boolean, state: GameState): boolean {
    if ('bit' in cond) {
        const bytes = state.flagSets?.[cond.bit.set] ?? [];
        const now = (bytes[cond.bit.index] ?? 0) & ~cond.bit.mask;
        bytes[cond.bit.index] = now | (want ? cond.bit.mask : 0);
    } else if ('byte' in cond) {
        const bytes = state.flagSets?.[cond.byte.set] ?? [];
        bytes[cond.byte.index] = want ? cond.byte.eq : cond.byte.eq ^ 0xff;
    } else if ('counter' in cond) {
        const holds = cond.gte ?? cond.lte ?? 0;
        const fails = cond.gte === undefined ? holds + 1 : holds - 1;
        state.counters = { ...state.counters, [cond.counter]: want ? holds : fails };
    } else return false;
    return true;
}

/** Changes the state so a condition that reads one value holds; false when `cond` isn't one. */
function makeLeaf(cond: Condition, want: boolean, state: GameState): boolean {
    if ('has' in cond)
        state.inventory = [
            ...(state.inventory ?? []).filter(i => i !== cond.has),
            ...(want ? [cond.has] : []),
        ];
    else if ('flag' in cond) state.flags[cond.flag] = want;
    else if ('at' in cond) state.locationId = want ? cond.at : 'nowhere';
    else if ('difficulty' in cond) state.difficulty = want ? cond.difficulty : 'other';
    else if ('variant' in cond) state.variant = want ? cond.variant : 'other';
    else return makeInNumbers(cond, want, state);
    return true;
}

/** Changes the state so that `cond` holds (or, for `want` false, doesn't). */
function make(cond: Condition, want: boolean, play: Play): void {
    const { state } = play;
    const each = (parts: readonly Condition[]) => parts.forEach(c => make(c, want, play));
    const one = (parts: readonly Condition[]) => {
        if (parts[0] && !parts.some(c => evaluate(c, state) === (want ? 'met' : 'unmet')))
            make(parts[0], want, play);
    };
    if ('all' in cond) (want ? each : one)(cond.all);
    else if ('any' in cond) (want ? one : each)(cond.any);
    else if ('not' in cond) make(cond.not, !want, play);
    else if ('mission' in cond) {
        const done = play.missions.get(cond.mission);
        if (done) make(done, want, play);
    } else guard(makeLeaf(cond, want, state), `playAsNext can't make ${JSON.stringify(cond)}`);
}

interface Gated {
    id: string;
    name: string;
    reveal: Condition;
    /** the item it is, which a step may hand the player */
    item?: string | undefined;
}

/** Every name with a `revealWhen` of its own. */
function gatedNames(cat: Catalogue): Gated[] {
    const of = (id: string, name: string, reveal: Condition | undefined, item?: string): Gated[] =>
        reveal ? [{ id, name, reveal, item }] : [];
    const entries = [...cat.reference.flatMap(s => s.entries), ...(cat.itemGuide ?? [])];
    return [
        ...cat.items.flatMap(i => of(`item ${i.id}`, i.label, i.revealWhen, i.id)),
        ...cat.missions.flatMap(m => of(`mission ${m.id}`, m.title, m.revealWhen)),
        ...entries.flatMap(e => of(`reference ${e.id}`, entryName(e.title), e.revealWhen, e.item)),
        ...cat.collectibles
            .filter(s => s.namesSafe !== true)
            .flatMap(s =>
                (s.entries ?? []).flatMap(e => of(`row ${s.id}/${e.id}`, e.name, e.revealWhen)),
            ),
    ];
}

const STORY = 'the story to play';

/** The variants a story may name: the catalogue's, or with none declared those a `when` names. */
function knownVariants(cat: Catalogue): Set<unknown> {
    if (cat.variants) return new Set(cat.variants.map(v => v.id));
    const named = new Set<unknown>();
    const chapters = cat.walkthrough?.chapters ?? [];
    for (const { when } of [...chapters, ...chapters.flatMap(c => c.steps)])
        leaves(when, (key, leaf) => {
            if (key === 'variant') named.add(leaf);
        });
    return named;
}

/** The catalogue and the story with their `{ ref }`s written out; refuses a variant not known. */
function withStory(input: Catalogue, story: Condition | undefined) {
    if (!story) return { cat: resolveNamedConditions(input), story };
    const conditions = { ...input.conditions, [STORY]: story };
    const cat = resolveNamedConditions({ ...input, conditions });
    const resolved = cat.conditions?.[STORY];
    const known = knownVariants(cat);
    leaves(resolved, (key, leaf) => {
        guard(
            key !== 'variant' || known.has(leaf),
            () => `${STORY}: ${String(leaf)} is no variant of this catalogue`,
        );
    });
    return { cat, story: resolved };
}

/** Throws when a step was never played because its story wasn't: the test would pass on nothing. */
function guardAllPlayed(cat: Catalogue, state: GameState, seen: readonly string[]): void {
    if (!cat.walkthrough) return;
    const ctx = createEvaluationContext(cat, state);
    const waiting = cat.walkthrough.chapters.find(c => chapterUnread(c, state, ctx));
    guard(
        !waiting,
        () => `chapter ${waiting?.id} has a step that waits for a story: give the story to play`,
    );
    guard(
        seen.length > 0 || walkthroughNow(cat.walkthrough, state, ctx).chapters.length > 0,
        'no step of the walkthrough is there: give the story to play',
    );
}

/**
 * Plays `input`'s walkthrough as Next: `seen` is the step ids in the order Next showed them, `told`
 * a line for each held-back thing a step's title names. Throws when a step's `done` can't be made
 * to hold, since it would stay next.
 *
 * A game with several stories is played once for each: `story` is what makes a story the one played
 * (`{ variant: 'second' }`, or a `{ ref }` to one of the catalogue's), held from the start. Throws,
 * rather than pass on steps never played (MISSIONS-72), when a step still waits for a story at the
 * end, when none is there at all, and on a variant the catalogue doesn't declare (with none
 * declared, one no `when` of the walkthrough names).
 */
export function playAsNext(
    input: Catalogue,
    story?: Condition,
): { seen: string[]; told: string[] } {
    const { cat, story: played } = withStory(input, story);
    const seen: string[] = [];
    const told: string[] = [];
    const state = newGame(cat);
    const play: Play = { state, missions: new Map(cat.missions.map(m => [m.id, m.done])) };
    if (played) make(played, true, play);
    const gated = gatedNames(cat);
    const nextNow = () =>
        cat.walkthrough &&
        findNextStep(cat.walkthrough, state, createEvaluationContext(cat, state));
    for (let next = nextNow(); next; next = nextNow()) {
        const { chapter, step } = next;
        guard(!seen.includes(step.id), `step ${step.id} stays next: its done can't hold`);
        seen.push(step.id);
        state.locationId = step.locationId ?? chapter.locationId ?? 'nowhere';
        const ctx = createEvaluationContext(cat, state);
        const named = gated.filter(
            g => namesMatcher([g.name])(step.title) && evaluate(g.reveal, state, ctx) !== 'met',
        );
        if (step.done) make(step.done, true, play);
        for (const g of named)
            if (g.item === undefined || !state.inventory?.includes(g.item))
                told.push(`${step.id}: "${step.title}" names ${g.id}`);
        /* a last fight the game never saves: nothing comes up after it */
        if (!step.done) break;
    }
    guardAllPlayed(cat, state, seen);
    return { seen, told };
}
