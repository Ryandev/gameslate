import { z } from 'zod';
import { UnityNativeSchema } from './unity-place-schema.js';
import { MONO_LIMITS } from './mono.js';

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
