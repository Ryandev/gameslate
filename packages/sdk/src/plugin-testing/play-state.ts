import type { Catalogue } from '../catalogue/catalogue.js';
import { resolveNamedConditions } from '../catalogue/resolve-named-conditions.js';
import type { Condition } from '../condition.js';
import { evaluate } from '../condition.js';
import { guard } from '../guard.js';
import type { GameState } from '../types.js';

/* A made-up play of a catalogue, for the walks beside this file: a new game, and any condition made to hold in it. */

export interface Play {
    /** the walk this play is for, named when a condition can't be made */
    walk: 'playAsNext' | 'playOutOfOrder' | 'storySamples' | 'unseenRows';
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
export function newGame(cat: Catalogue): GameState {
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
export function make(cond: Condition, want: boolean, play: Play): void {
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
    } else guard(makeLeaf(cond, want, state), `${play.walk} can't make ${JSON.stringify(cond)}`);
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
export function withStory(input: Catalogue, story: Condition | undefined) {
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
