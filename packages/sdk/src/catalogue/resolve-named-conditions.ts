import { guard } from '../guard.js';
import type { Catalogue } from './catalogue.js';

/*
 * A pack is written with `{ ref: '<name>' }` where a condition goes and a `conditions` table that
 * names each one (NAMEDCOND-01). `resolveNamedConditions` runs once where a catalogue is loaded
 * and replaces every `{ ref }` with the named condition's own object, so nothing that reads a
 * condition (`evaluate`, `collectReferences`, `ref-gates`) knows a name existed (NAMEDCOND-02).
 */

/** The longest chain of names, one naming the next: a cap, so a pack can't build a stack too deep
 * to walk (NAMEDCOND-06). */
export const MAX_NAMED_DEPTH = 16;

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
 * that names nothing, a cycle, a chain deeper than `MAX_NAMED_DEPTH`. The input is not changed.
 * A name that several places use is one object, so the resolved catalogue is no bigger than the
 * short one in memory (NAMEDCOND-03).
 */
export function resolveNamedConditionsOf(input: Catalogue): NamedConditionResolution {
    const catalogue = structuredClone(input);
    const table = catalogue.conditions ?? {};
    const problems = new Set<string>();
    const done = new Map<string, unknown>();

    const resolveName = (name: string, path: string[], where: string): unknown => {
        if (!Object.hasOwn(table, name)) {
            problems.add(`${where}: unknown condition "${name}"`);
            return { ref: name };
        }
        if (path.includes(name)) {
            problems.add(
                `condition cycle: ${[...path.slice(path.indexOf(name)), name].join(' -> ')}`,
            );
            return { ref: name };
        }
        if (path.length >= MAX_NAMED_DEPTH) {
            problems.add(
                `condition chain deeper than ${MAX_NAMED_DEPTH}: ${[...path, name].join(' -> ')}`,
            );
            return { ref: name };
        }
        if (done.has(name)) return done.get(name);
        const value = walk(table[name], [...path, name], `condition ${name}`);
        done.set(name, value);
        return value;
    };

    const walk = (value: unknown, path: string[], where: string): unknown => {
        const name = refName(value);
        if (name !== null) return resolveName(name, path, where);
        if (!isRecord(value)) return value;
        for (const [key, child] of Object.entries(value)) {
            Reflect.set(value, key, walk(child, path, `${where}.${key}`));
        }
        return value;
    };

    for (const [key, child] of Object.entries(catalogue)) {
        if (key !== 'conditions') Reflect.set(catalogue, key, walk(child, [], key));
    }
    for (const name of Object.keys(table)) Reflect.set(table, name, resolveName(name, [], ''));
    return problems.size > 0 ? { ok: false, problems: [...problems] } : { ok: true, catalogue };
}

/** The catalogue with its names resolved, for a loader to use: a name that names nothing, a cycle
 * or a chain too deep throws, the pack check having refused the pack before it got this far. */
export function resolveNamedConditions(catalogue: Catalogue): Catalogue {
    const result = resolveNamedConditionsOf(catalogue);
    guard(result.ok, () => `named conditions: ${result.ok ? '' : result.problems.join('; ')}`);
    return result.catalogue;
}
