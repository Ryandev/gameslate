import { z } from 'zod';
import { PluginIdSchema, PluginVersionSchema, Sha256Schema } from './plugin-package/manifest.js';
import { UpdateRefusalSchema } from './update-refusals.js';
import { LinuxUpdatesPartSchema } from './updates-linux.js';

/*
 * What the PC's updater tells Settings → Updates (docs/specs/updates.md). Every outcome is one of
 * a closed list the page words itself (UPDATES-19): nothing a download said is shown but the
 * signed manifest's release notes, as plain text.
 */

/** Why a check couldn't finish, with nothing wrong in what it fetched: the network, writing to
 * the disk, or anything else (`internal`, said in Mabel's window). */
export const UPDATE_FAILURES = ['unreachable', 'disk', 'internal'] as const;
export const UpdateFailureSchema = z.enum(UPDATE_FAILURES);
export type UpdateFailure = z.infer<typeof UpdateFailureSchema>;

/** The release notes: plain text from the signed manifest. */
export const MAX_RELEASE_NOTES_CHARS = 4000;
export const ReleaseNotesSchema = z.string().max(MAX_RELEASE_NOTES_CHARS);

/** A plugin in a new build that asks for more than the installed build's copy did
 * (UPDATES-14): its permissions in the cog's words. */
/** The bounds of one plugin's ask: the daemon clips a longer name or label and folds the rest
 * of a longer list into "and N more", so a release it can read can always be shown. */
export const ASK_NAME_MAX_CHARS = 200;
export const ASK_WANT_MAX_CHARS = 500;
export const ASK_WANTS_MAX = 200;
/* the update manifest's own cap on plugins */
export const ASKING_PLUGINS_MAX = 200;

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

/** The plugins' part of the one Updates page (PLUGINS-100): the switch they follow, when their
 * last check ended and succeeded (ms since the epoch), and how the last one failed, as one of the
 * closed list the page words itself; null when it did not. */
export const PluginUpdatesPartSchema = z
    .object({
        /** null when the PC's settings file can't be read: not known, never "on" */
        on: z.boolean().nullable(),
        lastCheckAt: z.number().int().nonnegative().nullable(),
        lastSuccessAt: z.number().int().nonnegative().nullable(),
        failure: z.enum(['unreachable', 'wrong-plugin', 'unreadable']).nullable(),
    })
    .strict();
export type PluginUpdatesPart = z.infer<typeof PluginUpdatesPartSchema>;
export type PluginCheckFailure = NonNullable<PluginUpdatesPart['failure']>;

/** What a failed plugin check says, in the core's words and never a plugin's or a server's: the PC
 * saves the sentence at the plugin (`checkError`), and Settings → Updates says it from `failure`
 * when no plugin carries it (UPDATES-45). */
export const PLUGIN_CHECK_FAILURE_WORDS: Readonly<Record<PluginCheckFailure, string>> = {
    unreachable: "Mabel couldn't reach the plugin's page.",
    'wrong-plugin': 'The page no longer holds this plugin.',
    unreadable: "Mabel couldn't read what the plugin's page holds.",
};

/** `GET /api/updates`: no updater outside the tester's build (UPDATES-08), the plugins' part everywhere. */
export const UpdatesResponseSchema = z.discriminatedUnion('updater', [
    z.object({ updater: z.literal(false), plugins: PluginUpdatesPartSchema }).strict(),
    z
        .object({
            updater: z.literal(true),
            plugins: PluginUpdatesPartSchema,
            /** the version the PC runs */
            installed: PluginVersionSchema,
            /** the Updates switch */
            on: z.boolean(),
            /** when the last check finished (ms since the epoch), or null */
            lastCheckAt: z.number().int().nonnegative().nullable(),
            status: UpdateStatusSchema,
            /** the build waiting in update/next that installs by itself, whatever the last check said:
             * null too for one whose install failed, which waits for Try again or the next start */
            staged: z
                .object({ version: PluginVersionSchema, notes: ReleaseNotesSchema })
                .strict()
                .nullable(),
            /** the last check couldn't finish, where `status` still says a version that didn't install
             * (UPDATES-43); left out otherwise */
            checkFailed: UpdateFailureSchema.optional(),
            /** what is new in the version the PC runs; left out when its notes aren't known */
            installedNotes: ReleaseNotesSchema.optional(),
            /** only on Linux, where a unit of its own installs what Mabel asks for (LINUXINSTALL-74) */
            linux: LinuxUpdatesPartSchema.optional(),
        })
        .strict(),
]);
export type UpdatesResponse = z.infer<typeof UpdatesResponseSchema>;
/** The PC's updater, as Settings → Updates shows it. */
export type UpdaterView = Omit<Extract<UpdatesResponse, { updater: true }>, 'plugins'>;

export const UpdateSwitchBodySchema = z.object({ on: z.boolean() }).strict();
export const UpdateAcceptBodySchema = z.object({ manifestSha256: Sha256Schema }).strict();
export const EmptyBodySchema = z.object({}).strict();
