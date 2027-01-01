import type { Bytes } from './bytes.js';
import { guard, guardNotNull } from './guard.js';
import type { MonoAnswer, MonoObjects } from './mono-schema.js';

/*
 * Asking for a Unity game's classes and fields by name (docs/specs/unity-mono.md). The query comes
 * from a plugin, so it is checked before the core looks anything up; the answer is the core's.
 */

export const MONO_LIMITS = {
    /** different queries one session may ask */
    queries: 8,
    /** characters of a query's JSON */
    queryChars: 64 * 1024,
    classes: 32,
    fields: 64,
    nameChars: 128,
} as const;

/** The most addresses one `readMany` takes. */
export const MAX_READ_MANY = 4096;
export type MonoFound = Extract<MonoAnswer, { kind: 'found' }>;

/** An answer as JSON, for `MonoAnswerSchema` to read back. */
export const monoAnswerJson = (answer: MonoAnswer): string =>
    JSON.stringify(answer, (_key, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
    );

function classIn(found: MonoFound, key: string) {
    const cls = Object.hasOwn(found.classes, key) ? found.classes[key] : undefined;
    guardNotNull(cls, () => `the query asked for no class ${key}`);
    return cls;
}

/** An instance field's offset in its object. */
export function getMonoField(found: MonoFound, key: string, field: string): number {
    const { fields } = classIn(found, key);
    const at = Object.hasOwn(fields, field) ? fields[field] : undefined;
    guardNotNull(at, () => `the query asked for no field ${field} of ${key}`);
    return at;
}

/** A static field's address. */
export function getMonoStatic(found: MonoFound, key: string, field: string): bigint {
    const { statics } = classIn(found, key);
    const at = Object.hasOwn(statics, field) ? statics[field] : undefined;
    guardNotNull(at, () => `the query asked for no static ${field} of ${key}`);
    return at;
}

/** Reads a C# string of at most `maxChars`: null when it can't be read or is longer, since a
 * length is the first thing a stale address gets wrong. */
export function readMonoString(
    memory: { read(address: bigint, byteLength: number): Bytes | null },
    address: bigint,
    { stringLength, stringChars }: MonoObjects,
    maxChars: number,
): string | null {
    guard(maxChars > 0, 'a string of no characters');
    const length = memory.read(address + BigInt(stringLength), 4)?.readInt32LE();
    if (length === undefined || length < 0 || length > maxChars) return null;
    if (length === 0) return '';
    const chars = memory.read(address + BigInt(stringChars), length * 2);
    if (!chars) return null;
    let text = '';
    for (let i = 0; i < length; i++) text += String.fromCharCode(chars.readUInt16LE(i * 2));
    return text;
}
