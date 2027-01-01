import { z } from 'zod';
import { PluginVersionSchema } from './plugin-package/manifest.js';
import { UpdateRefusalSchema } from './update-refusals.js';

/*
 * Mabel updating itself on Linux, as the PC tells Settings → Updates (docs/specs/linux-install.md,
 * LINUXINSTALL-65, 71 and 74). The updater is a unit of its own outside Mabel's sandbox: it writes how an
 * update went to a file, in this form, and Mabel only reads it. Every word is one of these lists, which
 * the page words itself: nothing a download said is in it.
 */

const version = PluginVersionSchema;

/** What asked: a tap on Install, or the switch once no game is read. */
export const LinuxAskedSchema = z.enum(['now', 'idle']);
export type LinuxAsked = z.infer<typeof LinuxAskedSchema>;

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
    /* the switch was turned off while its update was fetched: nothing was installed */
    z.object({ kind: z.literal('switched-off'), version }).strict(),
    /* it was put back before, so the switch leaves it alone */
    z.object({ kind: z.literal('held'), version }).strict(),
    z
        .object({
            kind: z.literal('put-back'),
            version,
            /** `failed`: it didn't go in or couldn't be started; `crashed`: it ended each time it was
             * started, or systemd left it down; `no-answer`: it ran and didn't answer in 3 minutes;
             * `interrupted`: the PC stopped half-way */
            why: z.enum(['failed', 'crashed', 'no-answer', 'interrupted']),
        })
        .strict(),
    z.object({ kind: z.literal('half-installed'), version }).strict(),
    z.object({ kind: z.literal('refused'), reason: UpdateRefusalSchema }).strict(),
    z
        .object({
            kind: z.literal('failed'),
            /** `busy`: another install runs; `no-answer`: Mabel didn't say whether a game is read;
             * `silent`: the version before is back and doesn't answer, and the switch holds that release */
            reason: z.enum(['unreachable', 'disk', 'busy', 'no-answer', 'silent', 'internal']),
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
        asked: LinuxAskedSchema,
        /** the version installed when it was written */
        installed: version,
        outcome: LinuxOutcomeSchema,
    })
    .strict();
export type LinuxResult = z.infer<typeof LinuxResultSchema>;

const since = z.number().int().nonnegative();

/** What Mabel has asked of the updater, and since when (ms since the epoch). */
export const LinuxRequestSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('none') }).strict(),
    /* found with the switch on while a game is read: asked for once the game ends */
    z.object({ kind: z.literal('after-game'), version, since }).strict(),
    /* asked for, and the updater has not taken it yet */
    z.object({ kind: z.literal('waiting'), since }).strict(),
    /* still not taken 30 s later: the updater on this PC didn't start */
    z.object({ kind: z.literal('not-picked-up'), since }).strict(),
]);
export type LinuxRequest = z.infer<typeof LinuxRequestSchema>;

/** Linux's part of `GET /api/updates`. */
export const LinuxUpdatesPartSchema = z
    .object({
        /** the updater's last word; null when there is none, or none this Mabel can read */
        result: LinuxResultSchema.nullable(),
        request: LinuxRequestSchema,
    })
    .strict();
export type LinuxUpdatesPart = z.infer<typeof LinuxUpdatesPartSchema>;
