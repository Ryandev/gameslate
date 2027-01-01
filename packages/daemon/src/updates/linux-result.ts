import { z } from 'zod';
import { PluginVersionSchema, UpdateRefusalSchema } from '@mabelguide/sdk';

/*
 * How an update on Linux went: `~/.local/share/mabel/update/result.json`, which the updater writes and
 * the boxed-in Mabel only reads (docs/specs/linux-install.md, LINUXINSTALL-65). Every word of it is one
 * of these lists, which Settings words itself: nothing a download said is in it.
 */

export const RESULT_FILE = 'result.json';

const version = PluginVersionSchema;

/** A tap on Install, or the switch. */
export const AskedSchema = z.enum(['now', 'idle']);
export type Asked = z.infer<typeof AskedSchema>;

export const LinuxOutcomeSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('working'),
            step: z.enum(['checking', 'downloading', 'installing']),
            /** null while checking */
            version: version.nullable(),
        })
        .strict(),
    z.object({ kind: z.literal('up-to-date') }).strict(),
    z.object({ kind: z.literal('installed'), version, from: version }).strict(),
    /* the switch's update waits: a game is being read */
    z.object({ kind: z.literal('game-running'), version }).strict(),
    /* it was put back before, so the switch leaves it alone */
    z.object({ kind: z.literal('held'), version }).strict(),
    z
        .object({
            kind: z.literal('put-back'),
            version,
            /** it didn't go in or didn't answer, or the PC stopped half-way */
            why: z.enum(['failed', 'interrupted']),
        })
        .strict(),
    z.object({ kind: z.literal('half-installed'), version }).strict(),
    z.object({ kind: z.literal('refused'), reason: UpdateRefusalSchema }).strict(),
    z
        .object({
            kind: z.literal('failed'),
            /** `busy`: another install runs; `no-answer`: Mabel didn't say whether a game is read, or
             * the version before is back and doesn't answer */
            reason: z.enum(['unreachable', 'disk', 'busy', 'no-answer', 'internal']),
        })
        .strict(),
    z
        .object({
            kind: z.literal('off'),
            reason: z.enum(['no-key', 'record-unreadable', 'not-a-release']),
        })
        .strict(),
]);
export type LinuxOutcome = z.infer<typeof LinuxOutcomeSchema>;

export const LinuxResultSchema = z
    .object({
        format: z.literal(1),
        /** when it was written, ms since the epoch */
        at: z.number().int().nonnegative(),
        asked: AskedSchema,
        /** the version installed when it was written */
        installed: version,
        outcome: LinuxOutcomeSchema,
    })
    .strict();
export type LinuxResult = z.infer<typeof LinuxResultSchema>;
