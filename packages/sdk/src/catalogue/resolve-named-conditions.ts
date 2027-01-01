import { guard } from '../guard.js';
import type { Catalogue } from './catalogue-schema.js';

/*
 * A pack is written with `{ ref: '<name>' }` where a condition goes and a `conditions` table that
 * names each one (NAMEDCOND-01). `resolveNamedConditions` runs once where a catalogue is loaded
 * and replaces every `{ ref }` with the named condition's own object, so nothing that reads a
 * condition (`evaluate`, `collectReferences`, `ref-gates`) knows a name existed (NAMEDCOND-02).
 */

/** The longest chain of names, one naming the next: a cap, so a pack can't build a stack too deep
 * to walk (NAMEDCOND-06). */
export const MAX_NAMED_DEPTH = 16;

/** The most nodes (every object, array and value, each use of a name counted) a named condition,
 * or all the uses of names in a catalogue, may write out to: a cap, so a small table of names that
 * each use the next several times can't take exponential time to read (NAMEDCOND-06). The biggest
 * pack known, the Star Fox 64 one, was about 98 KB of JSON written out; a node can take as few as
 * 2 bytes (`[1,2,3]`), so that is at most about 49,000 nodes, and the cap is twenty times that.
 * Written out to a million nodes is still read in well under a second. */
export const MAX_NAMED_SIZE = 1_000_000;

/** What resolving a value gives, with what a name later used again needs without a new walk. */
interface Resolved {
    value: unknown;
    /** the names on the longest chain below, this one first: its length is the depth */
    chain: string[];
    /** nodes, written out in full */
    size: number;
}

export type NamedConditionResolution =
    { ok: true; catalogue: Catalogue } | { ok: false; problems: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

/** `{ ref: 'name' }` and nothing else: the only shape a reference has. */
function refName(value: unknown): string | null {
    if (!isRecord(value) || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    return keys.length === 1 && keys[0] === 'ref' && typeof value['ref'] === 'string'
        ? value['ref']
        : null;
}

/**
 * The catalogue with each `{ ref }` replaced by the condition it names, or what is wrong: a name
 * that names nothing, a cycle, a chain deeper than `MAX_NAMED_DEPTH`, a name or a catalogue that
 * writes out to more than `MAX_NAMED_SIZE` nodes. The input is not changed. A name that several
 * places use is one object, so the resolved catalogue is no bigger than the short one in memory
 * (NAMEDCOND-03). Each finished name keeps its depth and size, so a name is walked once and the
 * caps hold whatever order the names are used in.
 */
export function resolveNamedConditionsOf(input: Catalogue): NamedConditionResolution {
    const catalogue = structuredClone(input);
    const table = catalogue.conditions ?? {};
    const problems = new Set<string>();
    const done = new Map<string, Resolved>();
    // One problem for the first chain too deep and one for the first name too big: the names
    // above them are too deep or too big for the same reason, and say so no better.
    let tooDeep = false;
    let tooBig = false;
    const refuseDepth = (names: string[]): void => {
        if (tooDeep) return;
        tooDeep = true;
        problems.add(
            `condition chain deeper than ${MAX_NAMED_DEPTH}: ${names.slice(0, MAX_NAMED_DEPTH + 1).join(' -> ')}`,
        );
    };
    const unresolved = (name: string): Resolved => ({ value: { ref: name }, chain: [], size: 1 });

    const resolveName = (name: string, path: string[], where: string): Resolved => {
        if (!Object.hasOwn(table, name)) {
            problems.add(`${where}: unknown condition "${name}"`);
            return unresolved(name);
        }
        if (path.includes(name)) {
            problems.add(
                `condition cycle: ${[...path.slice(path.indexOf(name)), name].join(' -> ')}`,
            );
            return unresolved(name);
        }
        // Already a full chain above this name: refused whatever order the names are used in, and
        // not walked, so a table of thousands of names in a chain can't overflow the stack.
        if (path.length >= MAX_NAMED_DEPTH) {
            refuseDepth([...path, name]);
            return unresolved(name);
        }
        const known = done.get(name);
        if (known) return known;
        const inner = walk(table[name], [...path, name], `condition ${name}`);
        // Only as much of the chain as the cap needs, so a long chain used from its tail, name by
        // name, doesn't keep a whole chain for each finished name.
        const chainOf = [name, ...inner.chain].slice(0, MAX_NAMED_DEPTH + 1);
        const resolved: Resolved = { ...inner, chain: chainOf };
        if (resolved.chain.length > MAX_NAMED_DEPTH) refuseDepth(resolved.chain);
        if (resolved.size > MAX_NAMED_SIZE && !tooBig) {
            tooBig = true;
            problems.add(
                `condition ${name} is too big: written out it is more than ${MAX_NAMED_SIZE} nodes`,
            );
        }
        done.set(name, resolved);
        return resolved;
    };

    let used = 0;
    const walk = (value: unknown, path: string[], where: string): Resolved => {
        const name = refName(value);
        if (name !== null) {
            const named = resolveName(name, path, where);
            // A use in the catalogue itself (not inside another name, whose size has it already).
            if (path.length === 0) used += named.size;
            return named;
        }
        if (!isRecord(value)) return { value, chain: [], size: 1 };
        let size = 1;
        let chain: string[] = [];
        for (const [key, child] of Object.entries(value)) {
            const walked = walk(child, path, `${where}.${key}`);
            Reflect.set(value, key, walked.value);
            size += walked.size;
            if (walked.chain.length > chain.length) chain = walked.chain;
        }
        return { value, chain, size };
    };

    for (const [key, child] of Object.entries(catalogue)) {
        if (key !== 'conditions') Reflect.set(catalogue, key, walk(child, [], key).value);
    }
    for (const name of Object.keys(table))
        Reflect.set(table, name, resolveName(name, [], '').value);
    if (used > MAX_NAMED_SIZE) {
        problems.add(
            `the catalogue's uses of conditions write out to more than ${MAX_NAMED_SIZE} nodes`,
        );
    }
    return problems.size > 0 ? { ok: false, problems: [...problems] } : { ok: true, catalogue };
}

/** The catalogue with its names resolved, for a loader to use: a name that names nothing, a cycle
 * or a chain too deep throws, the pack check having refused the pack before it got this far. */
export function resolveNamedConditions(catalogue: Catalogue): Catalogue {
    const result = resolveNamedConditionsOf(catalogue);
    guard(result.ok, () => `named conditions: ${result.ok ? '' : result.problems.join('; ')}`);
    return result.catalogue;
}
