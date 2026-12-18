import { z } from 'zod';

/*
 * Settings → Uninstall GameSlate (docs/specs/uninstall.md): what the PC tells its own page about
 * uninstalling it, and the one choice the page sends back.
 */

/** How the running GameSlate was put on the PC: by the Windows installer (its uninstaller is
 * found), from an unpacked folder (the tester's zip), or anywhere this page can't uninstall. */
export const UninstallInstallSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('installer'), folder: z.string() }).strict(),
    z.object({ kind: z.literal('unpacked'), folder: z.string() }).strict(),
    z.object({ kind: z.literal('unsupported') }).strict(),
]);
export type UninstallInstall = z.infer<typeof UninstallInstallSchema>;

/** GET /api/uninstall: another device learns only that it isn't the PC (UNINSTALL-02). */
export const UninstallResponseSchema = z.discriminatedUnion('here', [
    z.object({ here: z.literal(false) }).strict(),
    z
        .object({
            here: z.literal(true),
            install: UninstallInstallSchema,
            /** the folders GameSlate keeps its data in, as `~\…` (UNINSTALL-10) */
            dataFolders: z.array(z.string()),
            /** data folders an environment setting moved outside them: never removed */
            movedFolders: z.array(z.string()),
            /** the map builds' size on disk, or null for a daemon given no map-builds folder */
            mapBuildsBytes: z.number().int().nonnegative().nullable(),
            /** whether GameSlate has made its certificates (pairing.md) */
            certificates: z.boolean(),
            /** whether this run of GameSlate has started its uninstaller */
            started: z.boolean(),
        })
        .strict(),
]);
export type UninstallResponse = z.infer<typeof UninstallResponseSchema>;
/** The PC's own view of uninstalling it. */
export type UninstallView = Extract<UninstallResponse, { here: true }>;

/** POST /api/uninstall: the player's data choice, and nothing else. */
export const UninstallBodySchema = z.object({ keepData: z.boolean() }).strict();
export type UninstallBody = z.infer<typeof UninstallBodySchema>;

/** Why the uninstaller didn't start, in a closed list the page words itself (never the
 * runtime's text, which holds paths and the user name). */
export const UNINSTALL_FAILURES = ['not-found', 'refused', 'failed'] as const;
export const UninstallFailureSchema = z.enum(UNINSTALL_FAILURES);
export type UninstallFailure = z.infer<typeof UninstallFailureSchema>;

/** The answer to POST /api/uninstall. */
export const UninstallPostResponseSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('started') }).strict(),
    z.object({ kind: z.literal('failed'), reason: UninstallFailureSchema }).strict(),
    z.object({ kind: z.literal('refused'), error: z.string() }).strict(),
]);
export type UninstallPostResponse = z.infer<typeof UninstallPostResponseSchema>;
