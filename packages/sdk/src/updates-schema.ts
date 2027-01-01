import { z } from 'zod';
import { Sha256Schema } from './plugin-package/file-name.js';
import { PluginIdSchema, PluginVersionSchema } from './plugin-package/manifest-schema.js';
import {
    ASKING_PLUGINS_MAX,
    ASK_NAME_MAX_CHARS,
    ASK_WANTS_MAX,
    ASK_WANT_MAX_CHARS,
    MAX_RELEASE_NOTES_CHARS,
    UPDATE_FAILURES,
    UPDATE_REFUSALS,
} from './updates.js';

export const UpdateRefusalSchema = z.enum(UPDATE_REFUSALS);
export type UpdateRefusal = z.infer<typeof UpdateRefusalSchema>;
export const UpdateFailureSchema = z.enum(UPDATE_FAILURES);
export type UpdateFailure = z.infer<typeof UpdateFailureSchema>;
export const ReleaseNotesSchema = z.string().max(MAX_RELEASE_NOTES_CHARS);

export const PluginAskSchema = z
    .object({
        id: PluginIdSchema,
        name: z.string().max(ASK_NAME_MAX_CHARS),
        wants: z.array(z.string().max(ASK_WANT_MAX_CHARS)).max(ASK_WANTS_MAX),
    })
    .strict();
export type PluginAsk = z.infer<typeof PluginAskSchema>;

export const UpdateStatusSchema = z.discriminatedUnion('kind', [
    /* the build carries no root key (UPDATES-07) */
    z.object({ kind: z.literal('no-key') }).strict(),
    /* update/state.json can't be read (UPDATES-20) */
    z.object({ kind: z.literal('state-unreadable') }).strict(),
    z.object({ kind: z.literal('not-checked') }).strict(),
    z.object({ kind: z.literal('checking') }).strict(),
    z.object({ kind: z.literal('up-to-date') }).strict(),
    /* found by Check now with the switch off: nothing downloaded or staged (UPDATES-09) */
    z
        .object({
            kind: z.literal('available'),
            version: PluginVersionSchema,
            notes: ReleaseNotesSchema,
        })
        .strict(),
    /* checked and staged in update/next: installs at the next start */
    z
        .object({
            kind: z.literal('ready'),
            version: PluginVersionSchema,
            notes: ReleaseNotesSchema,
        })
        .strict(),
    z
        .object({
            kind: z.literal('needs-yes'),
            version: PluginVersionSchema,
            notes: ReleaseNotesSchema,
            manifestSha256: Sha256Schema,
            plugins: z.array(PluginAskSchema).max(ASKING_PLUGINS_MAX),
        })
        .strict(),
    /* the switch went off with a build staged: it was removed, so nothing installs (UPDATES-23) */
    z.object({ kind: z.literal('discarded'), version: PluginVersionSchema }).strict(),
    /* a staged build was handed to the launcher but this build is still the one running */
    z.object({ kind: z.literal('install-failed'), version: PluginVersionSchema }).strict(),
    /* the launcher put the build before back: this version didn't start, and is held (UPDATES-25,
     * 26); null when the record named none, and the switch was turned off instead */
    z.object({ kind: z.literal('put-back'), version: PluginVersionSchema.nullable() }).strict(),
    z.object({ kind: z.literal('refused'), reason: UpdateRefusalSchema }).strict(),
    z.object({ kind: z.literal('failed'), reason: UpdateFailureSchema }).strict(),
]);
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

/** `GET /api/updates`: no updater outside the tester's build (UPDATES-08). */
export const UpdatesResponseSchema = z.discriminatedUnion('updater', [
    z.object({ updater: z.literal(false) }).strict(),
    z
        .object({
            updater: z.literal(true),
            /** the version the PC runs */
            installed: PluginVersionSchema,
            /** the Updates switch */
            on: z.boolean(),
            /** when the last check finished (ms since the epoch), or null */
            lastCheckAt: z.number().int().nonnegative().nullable(),
            status: UpdateStatusSchema,
            /** the build waiting in update/next for the next start, whatever the last check said */
            staged: z
                .object({ version: PluginVersionSchema, notes: ReleaseNotesSchema })
                .strict()
                .nullable(),
        })
        .strict(),
]);
export type UpdatesResponse = z.infer<typeof UpdatesResponseSchema>;

export const UpdateSwitchBodySchema = z.object({ on: z.boolean() }).strict();
export const UpdateAcceptBodySchema = z.object({ manifestSha256: Sha256Schema }).strict();
export const EmptyBodySchema = z.object({}).strict();
