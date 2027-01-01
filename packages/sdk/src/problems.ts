import { z } from 'zod';
import { PluginIdSchema, PluginVersionSchema } from './plugin-package/manifest.js';

/*
 * Problem records (docs/specs/reports.md): what the core writes down when a plugin, the daemon,
 * the page or the game reader fails, and what a problem report may say about it. A record is made
 * by the core where it caught the failure and holds no text: kinds and reasons are enums, ids
 * match their patterns, positions are bounded integers (REPORTS-07). A plugin's message or stack
 * string, a path or an address has no field to go in.
 */

/** How a plugin's live code failed, as the core saw it, never as the error said (REPORTS-10). */
export const PLUGIN_FAULT_KINDS = [
    'threw',
    'over-time',
    'over-memory',
    'stack-overflow',
    'over-read-budget',
    'refused-hook-call',
    'invalid-state',
    'invalid-views',
    'unparseable-output',
    'oversized-output',
] as const;
export const PluginFaultKindSchema = z.enum(PLUGIN_FAULT_KINDS);
export type PluginFaultKind = z.infer<typeof PluginFaultKindSchema>;

/** The live sandbox's host functions, by `<global>.<name>`: the hooks a refusal can name. */
export const HOST_HOOKS = [
    '__gsHost.read',
    '__gsHost.isValidRange',
    '__gsHost.resolveSymbol',
    '__gsHost.refreshMappings',
    '__gsHost.scan',
    '__gsHost.readMany',
    '__gsHost.findMono',
    '__gsHost.log',
    '__gsWasm.call',
    '__gsWasm.read',
    '__gsWasm.write',
    '__gsWasm.memoryBytes',
] as const;
export const HostHookSchema = z.enum(HOST_HOOKS);
export type HostHook = z.infer<typeof HostHookSchema>;

/* The most lines a plugin's frame may name: the biggest bundle today has about 30,000, and a
 * plugin chooses its line, so the bound is the bits it can carry (REPORTS-08). */
export const MAX_PLUGIN_LINE = 65_535;
const PluginLine = z.number().int().min(1).max(MAX_PLUGIN_LINE);
/* a position in the core's own code (a minified web bundle is a few long lines) */
const Line = z.number().int().min(1).max(10_000_000);
const Column = z.number().int().min(1).max(100_000_000);

/** A schema path made from the schema's own keys: a key a plugin chose is `*`, an index `[]`. */
export const SchemaPathSchema = z
    .string()
    .max(200)
    .regex(/^(?:[A-Za-z][A-Za-z0-9]{0,63}|\*|\[\])(?:\.(?:[A-Za-z][A-Za-z0-9]{0,63}|\*|\[\]))*$/);

/** A build id as the manifest pins it. */
/** A build id as a record may hold it. */
export const BuildIdSchema = z.string().regex(/^[A-Za-z0-9._-]{1,128}$/);

/** What the live sandbox says about one failure (the plugin's id and version are added by the
 * loader, from the pinned manifest). */
export const PluginProblemSchema = z
    .object({
        kind: PluginFaultKindSchema,
        gameId: PluginIdSchema.optional(),
        buildId: BuildIdSchema.optional(),
        hook: HostHookSchema.optional(),
        path: SchemaPathSchema.optional(),
        /** the top frame's line in the plugin's live.js */
        line: PluginLine.optional(),
    })
    .strict();
export type PluginProblem = z.infer<typeof PluginProblemSchema>;

/** One frame of the core's own code: a line and column in its bundle. */
export const CodePositionSchema = z.object({ line: Line, column: Column }).strict();
export type CodePosition = z.infer<typeof CodePositionSchema>;

/** A page script's file name: the app's own bundle under /assets/, never a path. */
export const PageScriptSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}\.js$/);

/** Why the game named for RetroArch's network commands couldn't be read (REPORTS-19). */
export const READER_REASONS = [
    'no-plugin',
    'unreadable-file',
    'unverified-build',
    'image-refused',
    'not-over-netcmd',
    'memory-not-found',
    'attach-failed',
] as const;
export const ReaderReasonSchema = z.enum(READER_REASONS);
export type ReaderReason = z.infer<typeof ReaderReasonSchema>;

/** A console as the core names its platforms (`Platform.id`). */
const ConsoleIdSchema = z.string().regex(/^[a-z0-9]{1,20}$/);

/** A position in the core's source, named through its own source map. */
export const SourcePositionSchema = z
    .object({
        file: z
            .string()
            .max(200)
            .regex(/^[A-Za-z0-9_@-][A-Za-z0-9_@.-]*(?:\/[A-Za-z0-9_@.-]+)*$/)
            .refine(f => !f.split('/').includes('..'), 'a path inside the source tree'),
        line: Line,
    })
    .strict();
export type SourcePosition = z.infer<typeof SourcePositionSchema>;

/**
 * What a device refused when the Map's 3D picture couldn't be drawn (REPORTS-56): no graphics
 * context, its shader, the picture's upload, an error while drawing, or context after context lost.
 */
export const MapNotDrawnSchema = z.enum([
    'no-context',
    'no-shader',
    'upload-refused',
    'gl-error',
    'contexts-lost',
]);
export type MapNotDrawn = z.infer<typeof MapNotDrawnSchema>;

export const ProblemRecordSchema = z.discriminatedUnion('source', [
    z
        .object({
            source: z.literal('plugin'),
            plugin: z
                .object({
                    id: PluginIdSchema,
                    version: PluginVersionSchema,
                    sdkApi: z.number().int().min(1).max(1000),
                })
                .strict(),
            problem: PluginProblemSchema,
        })
        .strict(),
    z
        .object({
            source: z.literal('daemon'),
            kind: z.enum(['uncaught-exception', 'unhandled-rejection']),
            /** frames of its own bundle, named through its map when the record was written */
            frames: z.array(SourcePositionSchema).max(3),
        })
        .strict(),
    z
        .object({
            source: z.literal('page'),
            kind: z.enum(['uncaught-error', 'unhandled-rejection', 'map-not-drawn']),
            /** why, for a map not drawn */
            reason: MapNotDrawnSchema.optional(),
            /** named through the web build's map when the record was written */
            at: SourcePositionSchema.optional(),
        })
        .strict(),
    z
        .object({
            source: z.literal('reader'),
            kind: z.literal('game-not-identified'),
            console: ConsoleIdSchema.optional(),
            reason: ReaderReasonSchema,
        })
        .strict(),
]);
export type ProblemRecord = z.infer<typeof ProblemRecordSchema>;

/** Whether a record may go in a report: not yet, already, or past its source's cap (REPORTS-13). */
export const ProblemStatusSchema = z.enum(['new', 'reported', 'over-cap']);
export type ProblemStatus = z.infer<typeof ProblemStatusSchema>;

/** A record as Settings lists it (GET /api/problems). A plugin's has no day and no count
 * (REPORTS-08); a core record's count is only "once" or "several" (REPORTS-14). */
export const ProblemViewSchema = z
    .object({
        id: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        record: ProblemRecordSchema,
        status: ProblemStatusSchema,
        day: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
        count: z.enum(['once', 'several']).optional(),
    })
    .strict()
    .refine(v => v.record.source !== 'plugin' || (v.day === undefined && v.count === undefined), {
        message: "a plugin's record has no day and no count",
    });
export type ProblemView = z.infer<typeof ProblemViewSchema>;

export const ProblemsResponseSchema = z
    .object({
        /* `dev` when the daemon runs from source */
        coreVersion: z.string().regex(/^(?:\d+\.\d+\.\d+|dev)$/),
        os: z.string().regex(/^[a-z0-9]{1,20} [a-z0-9]{1,20}$/),
        /** newest first */
        problems: z.array(ProblemViewSchema).max(100),
    })
    .strict();
export type ProblemsResponse = z.infer<typeof ProblemsResponseSchema>;

/** The most characters of a plugin's own words the PC's page shows (REPORTS-26). */
export const MAX_PLUGIN_SAID_CHARS = 300;

/**
 * A plugin's own words (its error's message) as the PC's own page may show them (REPORTS-26):
 * white space runs made one space, control and formatting characters (bidirectional overrides,
 * zero-width joiners), blank Hangul fillers and lone surrogates removed, a run of combining marks
 * cut to its first, at most MAX_PLUGIN_SAID_CHARS characters with "…" ending a longer
 * one. Null when nothing is left. The text stays hostile: it is shown as plain text only, and
 * never goes in a record or a report.
 */
export function plainPluginText(text: string): string | null {
    /* line breaks and tabs are space first, so stripping control characters joins no words */
    const flat = text
        .replace(/\s+/gu, ' ')
        .replace(/[\p{Cc}\p{Cf}\p{Cs}\u115F\u1160\u3164\uFFA0]/gu, '')
        /* one combining mark a letter: stacked ones draw over the rows around the line */
        .replace(/(\p{M})\p{M}+/gu, '$1')
        .replace(/ {2,}/g, ' ');
    const chars = Array.from(flat.trim());
    if (chars.length === 0) return null;
    if (chars.length <= MAX_PLUGIN_SAID_CHARS) return chars.join('');
    return `${chars
        .slice(0, MAX_PLUGIN_SAID_CHARS - 1)
        .join('')
        .trimEnd()}…`;
}

/** A plugin's words as they cross to the daemon and the PC's page: already plain (REPORTS-26). */
export const PluginSaidSchema = z
    .string()
    .min(1)
    .refine(t => plainPluginText(t) === t, 'plain text, at most 300 characters');

/** GET /api/problems/messages, the PC's own page only: each plugin problem's own words, by the
 * problem's id in /api/problems (REPORTS-26). */
export const ProblemMessagesResponseSchema = z
    .object({
        messages: z
            .array(
                z
                    .object({
                        id: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
                        text: PluginSaidSchema,
                    })
                    .strict(),
            )
            .max(100),
    })
    .strict();
export type ProblemMessagesResponse = z.infer<typeof ProblemMessagesResponseSchema>;

/** POST /api/problems/page: all the page may say about its own failure (REPORTS-18, REPORTS-56). */
export const PageProblemBodySchema = z.union([
    z
        .object({
            kind: z.enum(['uncaught-error', 'unhandled-rejection']),
            script: PageScriptSchema.optional(),
            at: CodePositionSchema.optional(),
        })
        .strict(),
    z.object({ kind: z.literal('map-not-drawn'), reason: MapNotDrawnSchema }).strict(),
]);
export type PageProblemBody = z.infer<typeof PageProblemBodySchema>;

/** POST /api/problems/reported: the records the tester just opened or copied a report of. */
export const ReportedBodySchema = z
    .object({ ids: z.array(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)).max(100) })
    .strict();

/* type guards that keep zod's inner schemas typed (an instanceof check alone leaves them any) */
type Schema = z.ZodTypeAny;
const isWrapper = (s: Schema): s is z.ZodOptional<Schema> | z.ZodNullable<Schema> =>
    s instanceof z.ZodOptional || s instanceof z.ZodNullable;
const isDefault = (s: Schema): s is z.ZodDefault<Schema> | z.ZodReadonly<Schema> =>
    s instanceof z.ZodDefault || s instanceof z.ZodReadonly;
const isEffects = (s: Schema): s is z.ZodEffects<Schema> => s instanceof z.ZodEffects;
const isLazy = (s: Schema): s is z.ZodLazy<Schema> => s instanceof z.ZodLazy;
const isObject = (s: Schema): s is z.ZodObject<z.ZodRawShape> => s instanceof z.ZodObject;
const isRecord = (s: Schema): s is z.ZodRecord<z.ZodString, Schema> => s instanceof z.ZodRecord;
const isArray = (s: Schema): s is z.ZodArray<Schema> => s instanceof z.ZodArray;

/* the schema inside a wrapper (optional, nullable, default, refine, lazy), or itself */
function unwrapSchema(schema: Schema): Schema {
    if (isWrapper(schema)) return unwrapSchema(schema.unwrap());
    if (isDefault(schema)) return unwrapSchema(schema._def.innerType);
    if (isEffects(schema)) return unwrapSchema(schema.innerType());
    if (isLazy(schema)) return unwrapSchema(schema.schema);
    return schema;
}

/* the object shape a schema is, if it is one */
const shapeOf = (schema: Schema | null): z.ZodRawShape | null => {
    const s = schema === null ? null : unwrapSchema(schema);
    return s !== null && isObject(s) ? s.shape : null;
};

/* the schema a path segment leads to, or null where the walk can't follow (a union, a tuple) */
function childSchema(schema: Schema | null, segment: string | number): Schema | null {
    if (schema === null) return null;
    const s = unwrapSchema(schema);
    const shape = shapeOf(s);
    if (shape && typeof segment === 'string')
        return Object.hasOwn(shape, segment) ? (shape[segment] ?? null) : null;
    if (isRecord(s)) return s.valueSchema;
    if (isArray(s)) return s.element;
    return null;
}

/* a key the schema names: an object's own property, a plain identifier */
const NAMED_KEY = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

/* what a path segment the schema doesn't name becomes: `[]` for an index, `*` for a chosen key */
const unnamedPart = (segment: string | number): string =>
    typeof segment === 'number' ? '[]' : '*';

/**
 * A validation issue's path as a report may give it (REPORTS-12): a key survives only where the
 * schema itself names it, as an object's property; a record's key, which the plugin chose, is
 * `*`, and an index `[]`. Where the walk can't follow the schema (a union), every later key is `*`.
 */
export function schemaPathShape(schema: Schema, path: ReadonlyArray<string | number>): string {
    let at: Schema | null = schema;
    const parts: string[] = [];
    for (const segment of path.slice(0, 20)) {
        const shape = shapeOf(at);
        const named =
            typeof segment === 'string' &&
            shape !== null &&
            Object.hasOwn(shape, segment) &&
            NAMED_KEY.test(segment);
        parts.push(named ? String(segment) : unnamedPart(segment));
        at = childSchema(at, segment);
    }
    return parts.join('.');
}
