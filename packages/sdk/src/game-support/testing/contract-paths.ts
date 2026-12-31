import { z } from 'zod';
import { guard } from '../../guard.js';

/*
 * Every place of the contract a game can fill in, as a path (docs/specs/game-support.md, SUPPORT-48):
 * `item.icon`, a word of a closed list as `theme.frame=page`. Read from the zod schemas themselves, so
 * a field added to one is on the list the day it is added.
 */

type Schema = z.ZodTypeAny;

/** The contract's schemas by the name a path starts with. One held in another is read once, under its own name. */
export type ContractRoots = Readonly<Record<string, Schema>>;

/* what is inside a wrapper that adds a check, a default or an "or none", but no field; zod types it
 * `any`, so whoever asks checks that it is a schema */
function unwrapped(schema: Schema): unknown {
    if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return schema.unwrap();
    if (schema instanceof z.ZodDefault) return schema.removeDefault();
    if (schema instanceof z.ZodEffects) return schema.innerType();
    if (schema instanceof z.ZodArray) return schema.element;
    if (schema instanceof z.ZodRecord) return schema.valueSchema;
    return undefined;
}

/* a text, a number, a yes or no, a point: nothing further inside */
const PLAIN = [
    z.ZodString,
    z.ZodNumber,
    z.ZodBoolean,
    z.ZodTuple,
    z.ZodNever,
    z.ZodNull,
    z.ZodUnknown,
] as const;

/* zod types these `any`: read as unknown, and checked */
function listed(options: unknown): readonly unknown[] {
    guard(Array.isArray(options), 'the choices of a schema are not a list');
    return options;
}
function fieldsOf(shape: unknown): [string, unknown][] {
    guard(typeof shape === 'object' && shape !== null, 'the fields of a schema are not an object');
    return Object.entries(shape);
}

/* the words of a closed list; undefined for any other schema */
function wordsOf(schema: Schema): readonly string[] | undefined {
    if (schema instanceof z.ZodEnum) return listed(schema.options).map(String);
    if (schema instanceof z.ZodLiteral) return [String(schema.value)];
    return undefined;
}

/* an `any` of zod's as the schema it is */
function asSchema(at: string, value: unknown): Schema {
    guard(value instanceof z.ZodType, () => `${at}: not a schema`);
    return value;
}

/* the schemas a field's own schema stands for: each side of an "either or", an object as itself */
function objectsOf(at: string, schema: Schema, stop: ReadonlySet<Schema>): Schema[] {
    if (stop.has(schema)) return [];
    const inner = unwrapped(schema);
    if (inner instanceof z.ZodType) return objectsOf(at, inner, stop);
    if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) {
        return listed(schema.options).flatMap(option => objectsOf(at, asSchema(at, option), stop));
    }
    if (PLAIN.some(kind => schema instanceof kind)) return [];
    if (schema instanceof z.ZodObject || wordsOf(schema) !== undefined) return [schema];
    throw new Error(`${at}: a ${schema.constructor.name} is not one this reads`);
}

/**
 * Every field path under each root, sorted, each once. A schema met inside another that is a root
 * itself, or one of `leaves` (a condition, which holds conditions without end), is not opened there.
 * A kind of schema this can't read throws: a part of the contract passed over in silence is the one a
 * feature would be missed in.
 */
export function contractPaths(roots: ContractRoots, leaves: readonly Schema[] = []): string[] {
    const stop = new Set<Schema>([...Object.values(roots), ...leaves]);
    const found = new Set<string>();
    const open = (at: string, parts: readonly Schema[]): void => {
        for (const part of parts) {
            for (const word of wordsOf(part) ?? []) found.add(`${at}=${word}`);
            if (!(part instanceof z.ZodObject)) continue;
            for (const [key, inside] of fieldsOf(part.shape)) {
                const field = asSchema(`${at}.${key}`, inside);
                found.add(`${at}.${key}`);
                open(`${at}.${key}`, objectsOf(`${at}.${key}`, field, stop));
            }
        }
    };
    for (const [name, schema] of Object.entries(roots)) {
        open(name, objectsOf(name, schema, new Set([...stop].filter(s => s !== schema))));
    }
    return [...found].sort();
}

/* one name against one path: itself, `*.id` (that field of any schema), `x.*` (every field straight
 * under x, with its words) or `x=*` (every word of a closed list) */
function covers(name: string, path: string): boolean {
    if (name === path) return true;
    const [field = ''] = path.split('=');
    if (name.startsWith('*.')) return path.slice(path.indexOf('.')) === name.slice(1);
    if (name.endsWith('=*')) return path !== field && field === name.slice(0, -2);
    if (name.endsWith('.*')) return field.slice(0, field.lastIndexOf('.')) === name.slice(0, -2);
    return false;
}

/** The paths a name stands for: more than one only for a name with a star. */
export const coveredBy = (name: string, paths: readonly string[]): string[] =>
    paths.filter(p => covers(name, p));

export interface FieldFaults {
    /** paths no feature names and nothing exempts */
    unnamed: string[];
    /** names that match no path: the field is gone, or was never there */
    stale: string[];
    /** paths a feature names and the exempt list has too */
    both: string[];
}

/** The contract against the names given to it. A closed list one of whose words is named needs no name
 * itself, and each of its other words still does. */
export function fieldFaults(
    paths: readonly string[],
    named: readonly string[],
    exempt: readonly string[],
): FieldFaults {
    const isIn = (names: readonly string[], path: string) => names.some(n => covers(n, path));
    const lists = new Set([...named, ...exempt].flatMap(n => (/=/.test(n) ? n.split('=')[0] : [])));
    return {
        unnamed: paths.filter(p => !lists.has(p) && !isIn(named, p) && !isIn(exempt, p)),
        stale: [...named, ...exempt].filter(n => !paths.some(p => covers(n, p))),
        both: paths.filter(p => isIn(named, p) && isIn(exempt, p)),
    };
}
