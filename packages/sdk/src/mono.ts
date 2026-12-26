import { z } from 'zod';
import type { Bytes } from './bytes.js';
import { guard, guardNotNull } from './guard.js';
import { UnityNativeSchema } from './unity-place.js';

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

/* C#'s names and the compiler's (`<Logic>k__BackingField`, `List`1`), in ASCII: no name can break
 * a line of the log or carry a sentence into it */
const Name = z
    .string()
    .min(1)
    .max(MONO_LIMITS.nameChars)
    .regex(/^[\w.<>`$|-]+$/, 'a C# name in ASCII');
/* a class's, or its path when it is inside others: `Outer/Inner` (sdk 0.31.0) */
const ClassPath = z
    .string()
    .max(MONO_LIMITS.nameChars)
    .regex(/^[\w.<>`$|-]+(\/[\w.<>`$|-]+)*$/, 'a C# class in ASCII, `Outer/Inner` when nested');
const Names = z.array(Name).max(MONO_LIMITS.fields).readonly();

const MonoClassQuerySchema = z
    .object({
        /** the assembly's name, without `.dll` (`Assembly-CSharp`) */
        assembly: Name,
        /** absent for a class in no namespace */
        namespace: Name.optional(),
        /** the class's name; for one inside another, both: `Outer/Inner` */
        name: ClassPath,
        /** instance fields wanted, the class's own or a parent's */
        fields: Names.optional(),
        /** static fields wanted, of the class itself */
        statics: Names.optional(),
    })
    .strict();

/** The classes wanted, each under a key of the plugin's own. */
export const MonoQuerySchema = z
    .record(Name, MonoClassQuerySchema)
    .refine(q => Object.keys(q).length > 0, 'a query names a class')
    .refine(
        q => Object.keys(q).length <= MONO_LIMITS.classes,
        `a query names at most ${MONO_LIMITS.classes} classes`,
    );
export type MonoQuery = z.infer<typeof MonoQuerySchema>;

const Offset = z.number().int().nonnegative();
/* bigints don't cross the sandbox's boundary as JSON */
const Address = z
    .string()
    .regex(/^\d+$/)
    .transform(text => BigInt(text));

const MonoObjectsSchema = z.object({
    stringLength: Offset,
    stringChars: Offset,
    arrayLength: Offset,
    arrayItems: Offset,
});
/** Where this Mono keeps a string's and an array's length and contents, from the object's start. */
export type MonoObjects = z.infer<typeof MonoObjectsSchema>;

/** The core's answer, as it crosses the sandbox's boundary. */
export const MonoAnswerSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('found'),
        classes: z.record(
            z.string(),
            z.object({
                /** an instance field's offset in its object */
                fields: z.record(z.string(), Offset),
                /** a static field's address */
                statics: z.record(z.string(), Address),
            }),
        ),
        objects: MonoObjectsSchema,
        /** for `readUnityPlaces`; absent on cores before sdk 0.34.0 */
        native: UnityNativeSchema.optional(),
    }),
    z.object({ kind: z.literal('waiting'), for: z.array(z.string()) }),
    z.object({ kind: z.literal('refused'), reason: z.string() }),
]);
/** What a query found, what it still waits for, or why it is never answered. */
export type MonoAnswer = z.infer<typeof MonoAnswerSchema>;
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
