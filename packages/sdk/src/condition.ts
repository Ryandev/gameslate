import { z } from 'zod';
import { guard } from './guard.js';
import type { GameState } from './types.js';

/**
 * One condition language for everything a pack declares: mission done, collectible collected,
 * reference entry revealed, AI chip shown. Evaluated only here, so status logic never ends up
 * hand-written in widgets (docs/architecture-v3.md § Conditions).
 */
export type Condition =
    | { has: string }
    | { flag: string }
    | { bit: { set: string; index: number; mask: number } }
    /* a whole flag-set byte equals a value: a fingerprint, a level id, a state code */
    | { byte: { set: string; index: number; eq: number } }
    | { counter: string; gte?: number; lte?: number }
    | { mission: string }
    | { at: string }
    /* state.difficulty: a difficulty, or a phase of a game's clock (MM `day_1`) */
    | { difficulty: string }
    | { variant: string }
    /* a condition the pack's `conditions` table names, so a long chain is written once */
    | { ref: string }
    | { all: Condition[] }
    | { any: Condition[] }
    | { not: Condition };

/* Built once: z.lazy calls its getter on every parse, so a union built inside it was rebuilt for
 * each condition parsed, nested ones included. Reading SotN's map manifest held the daemon's
 * event loop for 1.4 s (profiled on the gaming PC, 2026-12-19). */
let conditionUnion: z.ZodType<Condition> | undefined;
export const ConditionSchema: z.ZodType<Condition> = z.lazy(
    () =>
        (conditionUnion ??= z.union([
            z.object({ has: z.string().min(1) }).strict(),
            z.object({ flag: z.string().min(1) }).strict(),
            z
                .object({
                    bit: z
                        .object({
                            set: z.string().min(1),
                            index: z.number().int().nonnegative(),
                            mask: z.number().int().min(1).max(255),
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    byte: z
                        .object({
                            set: z.string().min(1),
                            index: z.number().int().nonnegative(),
                            eq: z.number().int().min(0).max(255),
                        })
                        .strict(),
                })
                .strict(),
            z
                .object({
                    counter: z.string().min(1),
                    gte: z.number().optional(),
                    lte: z.number().optional(),
                })
                .strict(),
            z.object({ mission: z.string().min(1) }).strict(),
            z.object({ at: z.string().min(1) }).strict(),
            z.object({ difficulty: z.string().min(1) }).strict(),
            z.object({ variant: z.string().min(1) }).strict(),
            z.object({ ref: z.string().min(1) }).strict(),
            z.object({ all: z.array(ConditionSchema).min(1) }).strict(),
            z.object({ any: z.array(ConditionSchema).min(1) }).strict(),
            z.object({ not: ConditionSchema }).strict(),
        ])),
);

/**
 * `unknown` means the state needed to decide isn't streamed (an old bridge, an untracked flag
 * set). It is never collapsed to `unmet`: showing "missing" for something the player has
 * collected is the bug this prevents (.claude/rules/fail-loud.md).
 */
export type ConditionResult = 'met' | 'unmet' | 'unknown';

export interface EvaluationContext {
    /** Resolves `{ mission }` conditions. Missing → those conditions are `unknown`. */
    missionStatus?: (missionId: string) => ConditionResult;
    /** The pack's named conditions, which `{ ref }` conditions resolve against. A `{ ref }`
     * with no table, or naming nothing in it, throws: the pack contract check refuses the
     * second, and a context made by `createEvaluationContext` carries the table. */
    named?: Record<string, Condition>;
    /** Results of the named conditions, one per name: a context is made for one state
     * (`createEvaluationContext`), so a chain shared by many gates is read once. */
    namedResults?: Map<string, ConditionResult>;
    /** names being evaluated now, to refuse a cycle instead of overflowing the stack */
    namedInProgress?: Set<string>;
}

function fromBoolean(value: boolean): ConditionResult {
    return value ? 'met' : 'unmet';
}

/** An optional state field: absent means "not streamed", so unknown rather than unmet. */
function fromOptional(actual: string | undefined, expected: string): ConditionResult {
    return actual === undefined ? 'unknown' : fromBoolean(actual === expected);
}

/**
 * An inventory left out isn't read now (a menu), and an item in `inventoryUnread` is one the
 * decoder can't read: either is unknown, not "not held".
 */
function evaluateHas(item: string, state: GameState): ConditionResult {
    if (state.inventory === undefined || state.inventoryUnread?.includes(item)) return 'unknown';
    return fromBoolean(state.inventory.includes(item));
}

/** A counter's value, or undefined when the state doesn't carry it. */
export function readCounter(state: GameState, id: string): number | undefined {
    return state.counters?.[id];
}

function evaluateAll(parts: Condition[], state: GameState, ctx: EvaluationContext) {
    const results = parts.map(p => evaluate(p, state, ctx));
    if (results.includes('unmet')) return 'unmet';
    return results.includes('unknown') ? 'unknown' : 'met';
}

function evaluateAny(parts: Condition[], state: GameState, ctx: EvaluationContext) {
    const results = parts.map(p => evaluate(p, state, ctx));
    if (results.includes('met')) return 'met';
    return results.includes('unknown') ? 'unknown' : 'unmet';
}

function evaluateCounter(
    cond: { counter: string; gte?: number; lte?: number },
    state: GameState,
): ConditionResult {
    const value = readCounter(state, cond.counter);
    if (value === undefined) return 'unknown';
    if (cond.gte !== undefined && value < cond.gte) return 'unmet';
    if (cond.lte !== undefined && value > cond.lte) return 'unmet';
    return 'met';
}

/** A flag set not streamed, or an index past its end, is `undefined`: unknown, not zero. */
function readFlagSetByte(state: GameState, at: { set: string; index: number }): number | undefined {
    return state.flagSets?.[at.set]?.[at.index];
}

/** Leaf conditions read state directly; `null` means "not a leaf". */
function evaluateLeaf(
    cond: Condition,
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult | null {
    if ('has' in cond) return evaluateHas(cond.has, state);
    if ('flag' in cond) {
        const value = state.flags[cond.flag];
        return value === undefined ? 'unknown' : fromBoolean(value);
    }
    if ('bit' in cond) {
        const byte = readFlagSetByte(state, cond.bit);
        return byte === undefined ? 'unknown' : fromBoolean((byte & cond.bit.mask) !== 0);
    }
    if ('byte' in cond) {
        const byte = readFlagSetByte(state, cond.byte);
        return byte === undefined ? 'unknown' : fromBoolean(byte === cond.byte.eq);
    }
    if ('counter' in cond) return evaluateCounter(cond, state);
    if ('mission' in cond) return ctx.missionStatus?.(cond.mission) ?? 'unknown';
    if ('at' in cond) return fromBoolean(state.locationId === cond.at);
    if ('difficulty' in cond) return fromOptional(state.difficulty, cond.difficulty);
    if ('variant' in cond) return fromOptional(state.variant, cond.variant);
    return null;
}

/** A `{ ref }`: the named condition's result, evaluated once per context (one state). */
function evaluateRef(name: string, state: GameState, ctx: EvaluationContext): ConditionResult {
    const target = ctx.named?.[name];
    guard(target !== undefined, () => `condition ref "${name}" names no pack condition`);
    const cached = ctx.namedResults?.get(name);
    if (cached !== undefined) return cached;
    /* a cycle is refused by the pack contract check, so meeting one here is a bug, never an
     * answer */
    const inProgress = ctx.namedInProgress ?? new Set<string>();
    guard(!inProgress.has(name), () => `condition ref "${name}" refers to itself`);
    inProgress.add(name);
    try {
        const result = evaluate(target, state, { ...ctx, namedInProgress: inProgress });
        ctx.namedResults?.set(name, result);
        return result;
    } finally {
        inProgress.delete(name);
    }
}

function negate(result: ConditionResult): ConditionResult {
    if (result === 'unknown') return 'unknown';
    return result === 'met' ? 'unmet' : 'met';
}

export function evaluate(
    cond: Condition,
    state: GameState,
    ctx: EvaluationContext = {},
): ConditionResult {
    const leaf = evaluateLeaf(cond, state, ctx);
    if (leaf !== null) return leaf;
    if ('ref' in cond) return evaluateRef(cond.ref, state, ctx);
    if ('all' in cond) return evaluateAll(cond.all, state, ctx);
    if ('any' in cond) return evaluateAny(cond.any, state, ctx);
    if ('not' in cond) return negate(evaluate(cond.not, state, ctx));
    throw new Error(`Unhandled condition shape: ${JSON.stringify(cond)}`);
}

/** Every id a condition refers to, for the pack contract check. */
export interface ConditionReferences {
    items: string[];
    missions: string[];
    counters: string[];
    flagSets: string[];
    variants: string[];
    /** `{ flag }` keys (sdk 0.5.4: the AI prompt keeps only flags the pack reads) */
    flags: string[];
    /** `{ ref }` names: the pack's named conditions */
    refs: string[];
}

export function collectReferences(cond: Condition): ConditionReferences {
    const out: ConditionReferences = {
        items: [],
        missions: [],
        counters: [],
        flagSets: [],
        variants: [],
        flags: [],
        refs: [],
    };
    const walk = (c: Condition): void => {
        if ('has' in c) out.items.push(c.has);
        else if ('mission' in c) out.missions.push(c.mission);
        else if ('counter' in c) out.counters.push(c.counter);
        else if ('bit' in c) out.flagSets.push(c.bit.set);
        else if ('byte' in c) out.flagSets.push(c.byte.set);
        else if ('variant' in c) out.variants.push(c.variant);
        else if ('flag' in c) out.flags.push(c.flag);
        else if ('ref' in c) out.refs.push(c.ref);
        else if ('all' in c) c.all.forEach(walk);
        else if ('any' in c) c.any.forEach(walk);
        else if ('not' in c) walk(c.not);
    };
    walk(cond);
    return out;
}
