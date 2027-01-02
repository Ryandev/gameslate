import { z } from 'zod';
import {
    CREDIT_NAME_MAX,
    plainText,
    PluginCreditsSchema,
    shownAuthor,
    shownCredits,
} from './credits.js';
import { DISC_REGION_WORDS, DiscRegionSchema } from './disc-regions.js';
import { Sha256Schema } from './manifest.js';
import { PluginPermissionSchema } from './permissions.js';
import { FileLineSchema, PluginFilesSchema } from './file-grants.js';
import { ReadPlaceSchema } from './read-places.js';

/*
 * The daemon's plugin API for the cog (GET /api/plugins and the switch and job endpoints): what's
 * installed, each plugin's feature switches, and the extraction job, if any; and plugins added by
 * URL (preview, install, updates, remove).
 */

const Feature = z.object({ available: z.boolean(), on: z.boolean() });

/** A plugin the player added by URL; a preset (built with the core) has none. */
export const InstalledInfoSchema = z.object({
    /** the manifest or zip URL it was added from */
    url: z.string(),
    /** false for a plain zip: there is no manifest to check for updates */
    updates: z.boolean(),
    autoUpdate: z.boolean(),
    /** a newer version found at the URL, not installed yet */
    update: z
        .object({
            version: z.string(),
            /** its zip's sha256 */
            sha256: Sha256Schema,
            /** the hash of all this offer was drawn from: confirming sends it back, so only what
             * was shown installs (PLUGINS-112) */
            shown: Sha256Schema,
            /** permissions it asks for that this version doesn't have: it waits for consent */
            wants: z.array(PluginPermissionSchema),
            /** it installs itself (auto-update on, nothing new asked, not failed before, and the Updates switch on) */
            automatic: z.boolean(),
            /** it will install itself once no game from this plugin is running */
            waitingForGame: z.boolean(),
        })
        .nullable(),
    /** why the last update check failed, or "<version> couldn't be installed: <the reason>,
     * <the working version> is still in use" for a version that failed its checks or didn't load
     * (PLUGINS-09): the core's words, never the plugin's */
    checkError: z.string().nullable(),
    /** a plugin kept at this Mabel's pin (PLUGINS-102): the core's sentence saying its updates
     * come with Mabel; absent for any other. The card does not draw it yet */
    updatesWithMabel: z.string().optional(),
    /** true for a plugin from the core's index: it updates by itself, so it has no Update automatically switch (its setting is for a plugin added by link) */
    fromIndex: z.literal(true).optional(),
    /** an index install (SETTINGS-93): the core's newer pin, not installed until the player
     * confirms it (SETTINGS-95); null for any other, or when the pin isn't newer */
    index: z
        .object({
            version: z.string(),
            sha256: Sha256Schema,
            wants: z.array(PluginPermissionSchema),
            /** why it can't be installed (it needs a newer sdk), or null */
            blocked: z.string().nullable(),
        })
        .nullable(),
});
export type InstalledInfo = z.infer<typeof InstalledInfoSchema>;

/** The plugin whose asset code built a game's maps, as the build recorded it. */
export const MapsBuilderSchema = z.object({
    pluginId: z.string(),
    name: z.string(),
    version: z.string(),
});
export type MapsBuilder = z.infer<typeof MapsBuilderSchema>;

/** Whether a game's maps are what its installed plugin's asset code builds, told apart by that
 * code's and its WebAssembly's hashes (a release that changed neither is current). `older`: other
 * code built them; `unbuildable`: the installed plugin has no asset code for the game, so nothing
 * can rebuild them. `builtWith` is null for a build from before builds recorded it
 * (SETTINGS-45). */
export const MapsCodeSchema = z.discriminatedUnion('state', [
    z.object({ state: z.literal('current') }),
    z.object({ state: z.literal('older'), builtWith: MapsBuilderSchema.nullable() }),
    z.object({ state: z.literal('unbuildable'), builtWith: MapsBuilderSchema.nullable() }),
]);
export type MapsCode = z.infer<typeof MapsCodeSchema>;

/** Whether a game's maps are built on the PC (`local-assets/<id>/manifest.json`), by the cog or
 * by `extract-assets`, and by which asset code. Unknown when the daemon couldn't tell: never shown
 * as "not built". `lastBuildFailed` is the build record's own word that the last run failed, so it
 * outlives the job status (SETTINGS-140); left out otherwise, and by older daemons. */
export const MapsBuiltSchema = z.discriminatedUnion('state', [
    /** `at`: when the last whole build finished (ISO 8601) */
    z.object({
        state: z.literal('built'),
        at: z.string().datetime(),
        code: MapsCodeSchema,
        lastBuildFailed: z.literal(true).optional(),
    }),
    /* `someBuilt`: a run that stopped left maps on the PC, so Delete is offered (SETTINGS-696) */
    z.object({
        state: z.literal('none'),
        lastBuildFailed: z.literal(true).optional(),
        someBuilt: z.literal(true).optional(),
        /* the last run was cancelled (the player's no, or a delete): the PC builds nothing by itself */
        cancelled: z.literal(true).optional(),
    }),
    /** `code`: null when the build record can't be read */
    z.object({
        state: z.literal('unknown'),
        reason: z.string(),
        code: MapsCodeSchema.nullable(),
    }),
]);
export type MapsBuilt = z.infer<typeof MapsBuiltSchema>;

/** A game being read now (SETTINGS-71): from the daemon's record of what its readers attached to.
 * `known: false` is a game whose state arrives with no reader's record: said, never left out. The
 * program's name is the game's own (cleaned, cut at 64 characters); the rest is the manifest's
 * text or the core's. */
export const ReadingEntrySchema = z.object({
    gameId: z.string(),
    game: plainText(CREDIT_NAME_MAX),
    known: z.boolean(),
    program: z.string().max(64).nullable(),
    pid: z.number().int().nullable(),
    /** the matched build: its manifest name, else its id's first characters */
    build: plainText(CREDIT_NAME_MAX).nullable(),
    how: z
        .enum([
            'launch wrapper',
            "emulator's memory",
            "program's memory",
            "through RetroArch's network commands",
        ])
        .nullable(),
    plugin: z.object({ name: plainText(CREDIT_NAME_MAX), version: z.string() }).nullable(),
    /** ISO 8601 */
    since: z.string().datetime().nullable(),
});
export type ReadingEntry = z.infer<typeof ReadingEntrySchema>;

/** A plugin of the core's index that isn't installed (SETTINGS-86, 89): what installing asks,
 * from the index and not from anywhere on the network. */
export const KnownPluginSchema = z.object({
    id: z.string(),
    name: z.string(),
    version: z.string(),
    games: z.array(z.object({ id: z.string(), title: z.string() })),
    permissions: z.array(PluginPermissionSchema),
    files: z.array(FileLineSchema),
    /** the zip's sha256: Install sends it back and installs only that zip */
    sha256: Sha256Schema,
    /** why it can't be installed here (it needs a newer sdk), or null */
    blocked: z.string().nullable(),
});
export type KnownPlugin = z.infer<typeof KnownPluginSchema>;

/** The PC's answer on whether to ask "Build the maps for <game>?" (FIRSTRUN-10 to 15): the page
 * draws it and decides none of it. */
export const BuildAskSchema = z.object({
    /** the folder a build would use now: MAP-88's rule, one that holds the game's files; null
     * when there is none */
    folder: z.string().nullable(),
    /** no folder was looked for in any place the PC would offer (FIRSTRUN-15) */
    missing: z.boolean(),
    /** the player said Not now (FIRSTRUN-12) */
    declined: z.boolean(),
    /** how the last run with this asset code ended, when it was cancelled or failed: the
     * player's no, kept over a restart (MAP-81) */
    ended: z.enum(['cancelled', 'failed']).nullable(),
});
export type BuildAsk = z.infer<typeof BuildAskSchema>;

/** The folder the PC found a game running from (GAMEDIR-07). `lines` is what an agreement adds
 * (FIRSTRUN-90); an older daemon sends none, and the page still lists, so it defaults to empty. */
export const FoundFolderSchema = z.object({
    id: z.string(),
    folder: z.string(),
    lines: z.array(FileLineSchema).default([]),
    /** the same, folder by folder: what the pages draw (FILES-34) */
    places: z.array(ReadPlaceSchema).default([]),
    /** everything a build's question lists with this folder, each folder once, as the player's
     * answers will stand after its yes: that yes ends a hold on the game's maps (FILES-41,
     * SETTINGS-671) */
    asked: z.array(ReadPlaceSchema).default([]),
});

export const PluginViewSchema = z.object({
    id: z.string(),
    /* the manifest's rule: About shows it as a heading */
    name: plainText(CREDIT_NAME_MAX),
    version: z.string(),
    /** built and tested with another core version */
    untested: z.boolean(),
    /** why the plugin should be updated, each shown on its card, which is marked "needs an
     * update" (none is sent since contract 4 was refused, SETTINGS-832) */
    updateNotices: z.array(z.string()),
    /** null: a preset, which can be hidden but not removed */
    installed: InstalledInfoSchema.nullable(),
    /** it ships a THIRD_PARTY_NOTICES.md, served at /api/plugin-notices/<id> (Settings → About) */
    notices: z.boolean(),
    /** who made the plugin, from its manifest (null when it isn't one plain line) */
    author: z.preprocess(shownAuthor, plainText(CREDIT_NAME_MAX).nullable()),
    /** its manifest's credits, re-checked one by one by the manifest's own schema (#32):
     * `shownCredits` keeps the rest when one fails */
    credits: z.preprocess(shownCredits, PluginCreditsSchema),
    features: z.object({ live: Feature, assets: Feature }),
    /** whether the PC can read any of its games on Windows: one read inside an emulator, or a
     * program the core lists there. False says "Not read on Windows yet" on a Windows PC
     * (FIRSTRUN-32); absent from a PC that doesn't say, taken as unknown, never as false */
    readsOnWindows: z.boolean().optional(),
    /** what it may read and fetch, in the core's words: the permission lines shown at install
     * (SETTINGS-72); each line's own text is the manifest's, shown as text */
    mayRead: z.array(plainText(300)),
    /** the files its asset code reads, in Mabel's words, and whether the player accepted
     * them all (FILES-06, 11) */
    files: PluginFilesSchema,
    games: z.array(
        z.object({
            id: z.string(),
            title: z.string(),
            /** folders the player can build this game's maps from (only those that exist) */
            sources: z.array(
                z.object({
                    label: z.string(),
                    folder: z.string(),
                    /** how a screen names a folder the player agreed to (`~/…`, or its last
                     * part): `folder` is then a name that carries no path (GAMEDIR-07) */
                    shown: z.string().optional(),
                    /** the player blocked map builds from it (SETTINGS-76) */
                    blocked: z.boolean(),
                }),
            ),
            /** the player blocked reading this game, or the block file can't be used and every
             * game is treated as blocked (SETTINGS-73, 78) */
            blocked: z.boolean(),
            /** folders found that aren't offered, since they lead outside the game folders (a
             * link to an SD card), and why (SETTINGS-43) */
            unoffered: z.array(z.object({ folder: z.string(), reason: z.string() })).default([]),
            /** the folder the PC found this game running from, shown before anything is read
             * from it (GAMEDIR-07): `id` is what an answer names, `folder` how a screen says it */
            found: FoundFolderSchema.nullable().optional(),
            /** the files this game's maps are built from and the folders the manifest looks in,
             * one line per folder (FILES-32); absent for a game that can't build maps */
            lookedFor: z.array(FileLineSchema).optional(),
            /** what this game's maps are built from, folder by folder, with the folders the player
             * agreed to for it (SETTINGS-857); absent for a plugin that reads no files */
            places: z.array(ReadPlaceSchema).optional(),
            maps: MapsBuiltSchema,
            /** where a PC game works, made by the PC from the manifest's program builds and the core's
             * Windows list (SETTINGS-833): absent for a game with no program build (an emulated or
             * disc game) and from a PC that doesn't say */
            where: z.array(z.enum(['linux', 'proton', 'windows'])).optional(),
            /** what the first-run build question needs, decided by the PC (FIRSTRUN-10 to 15):
             * absent for a game that can't build maps */
            build: BuildAskSchema.optional(),
        }),
    ),
});
export type PluginView = z.infer<typeof PluginViewSchema>;
export type PluginFeature = keyof PluginView['features'];

export const JobStatusSchema = z.object({
    id: z.number().int(),
    gameId: z.string(),
    folder: z.string(),
    state: z.enum(['running', 'done', 'failed', 'cancelled']),
    total: z.number().int(),
    done: z.number().int(),
    built: z.number().int(),
    /** assets skipped because an earlier run built them from the same code and inputs */
    upToDate: z.number().int(),
    failed: z.number().int(),
    /** the asset that finished last */
    current: z.string().optional(),
    /** the assets being built right now (several, across builder threads) */
    building: z.array(z.string()).optional(),
    /** a build begun beside a running game: one thread, resting between parts (MAP-86, MAP-320) */
    gentle: z.boolean().optional(),
    /** a gentle build is between parts: `current` is dropped meanwhile (MAP-321) */
    resting: z.boolean().optional(),
    notes: z.array(z.string()),
    failures: z.array(z.object({ label: z.string(), error: z.string() })),
    error: z.string().optional(),
    /** maps from an earlier build stood when this one began (MAP-119): a failed build then says the
     * maps shown are those, if it built none; absent for a daemon that doesn't say */
    earlierMaps: z.boolean().optional(),
});
export type JobStatus = z.infer<typeof JobStatusSchema>;

/** A plugin the core found but refused to load (bad manifest, failed checks, a game another
 * plugin already provides). */
export const RefusedPluginSchema = z.object({
    /** its id, or its folder's name when its manifest can't be read */
    name: z.string(),
    version: z.string().nullable(),
    reason: z.string(),
});
export type RefusedPlugin = z.infer<typeof RefusedPluginSchema>;

export const PluginsResponseSchema = z.object({
    plugins: z.array(PluginViewSchema),
    /** this PC's home folder, which stands behind every `~` here: for drawing a folder in full and
     * nothing else, sent to a paired screen only (FILES-38). It often holds the player's name. */
    home: z.string().optional(),
    job: JobStatusSchema.nullable(),
    /** presets the player hid: not loaded, offered to show again; showing one whose files
     * aren't all accepted asks first (FILES-11) */
    hidden: z.array(
        z.object({
            id: z.string(),
            name: z.string(),
            version: z.string(),
            files: PluginFilesSchema,
        }),
    ),
    /** the index's plugins with no loaded copy and no install record (SETTINGS-89) */
    known: z.array(KnownPluginSchema),
    /** plugins found but not loaded, with the reason */
    refused: z.array(RefusedPluginSchema),
    /** where the installer's chosen plugins stand (PLUGINS-26, 95), as one word the PC works out: some not
     * installed yet and any of them has not failed (`coming`), all of them failed (`failed`), or none
     * wanted (null). No id and no text of a plugin or a failure goes out. Absent from a PC that does
     * not say: taken as null. */
    chosen: z.enum(['coming', 'failed']).nullable().optional(),
    /** why plugins can't be added, updated or removed right now (the daemon's install record is
     * damaged), or null */
    installError: z.string().nullable(),
    /** why no folder is offered for map builds to any plugin now (on Windows, until Windows has
     * said where the player's own files are: FILES-19), or null */
    foldersError: z.string().nullable(),
    /** why every plugin switch reads off (plugins.json can't be used), or null (SETTINGS-177) */
    switchesProblem: z.string().nullable(),
    /** what the player blocked that no loaded plugin offers now, so it can be allowed again; or
     * why the block file can't be used (SETTINGS-78, 79) */
    reading: z.array(ReadingEntrySchema),
    blocks: z.object({
        problem: z.string().nullable(),
        games: z.array(z.string()),
        folders: z.array(z.string()),
    }),
});
export type PluginsResponse = z.infer<typeof PluginsResponseSchema>;

/** What a URL holds, shown for the player to confirm before anything is installed. */
export const PluginPreviewSchema = z.object({
    url: z.string(),
    /** a published manifest (updates are checked), or a plain zip (no update checks) */
    kind: z.enum(['manifest', 'zip']),
    id: z.string(),
    name: z.string(),
    version: z.string(),
    games: z.array(z.object({ id: z.string(), title: z.string() })),
    permissions: z.array(PluginPermissionSchema),
    /** the files its asset code reads, one line per folder; installing accepts them (FILES-06,
     * 10) */
    files: z.array(FileLineSchema),
    /** the zip's sha256 */
    sha256: Sha256Schema,
    /** where that hash came from: the manifest, a `.zip.sha256` beside the zip, or only this
     * download */
    checksum: z.enum(['manifest', 'sidecar', 'none']),
    /** the version of this plugin already here, if any */
    replaces: z.object({ version: z.string(), preset: z.boolean() }).nullable(),
    /** the name the core's index gives this id, when the plugin takes a known plugin's id: it
     * isn't that plugin (SETTINGS-94) */
    knownAs: z.string().nullable(),
});
export type PluginPreview = z.infer<typeof PluginPreviewSchema>;

/** GET /api/maps-built/<gameId>, for the Map (MAP-17): the game's plugin as installed, and its
 * maps. */
export const MapsBuiltResponseSchema = z.object({
    plugin: MapsBuilderSchema,
    maps: MapsBuiltSchema,
});
export type MapsBuiltResponse = z.infer<typeof MapsBuiltResponseSchema>;

/** The game disc the PC reads on Windows (docs/specs/windows-installer.md, DISC-02..05): found
 * by itself, named by the player's setting, or why none is read. File names and folders only, as
 * screens name them (`~/…`): never a full path. */
export const DiscStatusSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('found'), game: z.string(), file: z.string(), folder: z.string() }),
    z.object({
        kind: z.literal('named'),
        file: z.string(),
        setting: z.enum(['MABEL_DISC', 'MABEL_NETCMD_DISC']),
        /** whether the named file is there: a typo or a moved disc is said, not read as named */
        there: z.boolean(),
    }),
    z.object({
        kind: z.literal('none'),
        folders: z.array(z.string()),
        /** files and folders found but not read, by name */
        unreadable: z.array(z.string()),
        /** discs of a version of a game a plugin reads, that it doesn't read */
        otherVersions: z.array(z.string()),
        /** files found but not read that are named by none of the lists here, only counted
         * (DISC-27) */
        notNamed: z.number().int().nonnegative(),
        /** discs in a form Mabel can't read, each with its file type (".chd") and the disc file
         * types of the games that look in its folder, ".cue" and ".bin" (DISC-23) */
        otherForms: z.array(
            z.object({ file: z.string(), form: z.string(), reads: z.array(z.string()) }),
        ),
        /** discs of a known game from another region, by the plugin's list of serials (DISC-24):
         * the region of the disc, and the region Mabel reads */
        otherRegions: z.array(
            z.object({ file: z.string(), region: DiscRegionSchema, reads: DiscRegionSchema }),
        ),
    }),
    z.object({ kind: z.literal('several'), files: z.array(z.string()) }),
    /** no search yet: why Mabel can't tell which folders it may look in (FILES-19) */
    z.object({ kind: z.literal('cant-tell'), reason: z.string() }),
]);
export type DiscStatus = z.infer<typeof DiscStatusSchema>;

/** GET /api/disc: null where the PC doesn't look for a disc (anywhere but Windows). */
export const DiscResponseSchema = z.object({ disc: DiscStatusSchema.nullable() });
export type DiscResponse = z.infer<typeof DiscResponseSchema>;

function noDiscMessage(folders: readonly string[]): string {
    return folders.length > 0
        ? `Mabel didn't find a game disc. Put your disc's files in ${folders.join(', or ')}, and it finds it by itself.`
        : 'Mabel has no game folder to look for a disc in: no loaded plugin names one it may read.';
}

/* the disc forms the game's own input declares, as the player is told (DISC-23) */
function readFormsSentence(reads: readonly string[]): string {
    const last = reads.at(-1);
    if (last === undefined) return '';
    const head = reads.slice(0, -1);
    const list = head.length > 0 ? `${head.join(', ')} and ${last}` : last;
    return ` Mabel reads ${list} files.`;
}

function notReadMessages(status: Extract<DiscStatus, { kind: 'none' }>): string[] {
    return [
        ...status.otherForms.map(
            f => `${f.file}: this is a ${f.form}.${readFormsSentence(f.reads)}`,
        ),
        ...status.otherRegions.map(
            r =>
                `${r.file}: this is the ${DISC_REGION_WORDS[r.region]} disc. Mabel reads the ${DISC_REGION_WORDS[r.reads]} one.`,
        ),
        ...(status.otherVersions.length > 0
            ? [
                  `It found ${status.otherVersions.join(', ')}: a version of the game its plugin doesn't read yet.`,
              ]
            : []),
        ...(status.unreadable.length > 0
            ? [`It couldn't read ${status.unreadable.join(', ')}: Mabel.log says why.`]
            : []),
        ...(status.notNamed > 0 ? [`And ${status.notNamed} more it didn't use.`] : []),
    ];
}

/** The disc's status in the player's words, for Settings and the screens' notice. */
export function discMessage(status: DiscStatus): string {
    switch (status.kind) {
        case 'found':
            return `Game disc: ${status.game} (${status.file} in ${status.folder})`;
        case 'named':
            return status.there
                ? `Game disc: ${status.file} (named by ${status.setting})`
                : `${status.setting} names ${status.file}, which isn't there: Mabel reads no disc.`;
        case 'none':
            return [noDiscMessage(status.folders), ...notReadMessages(status)].join(' ');
        case 'several':
            return `Mabel found more than one game disc: ${status.files.join(', ')}. Keep one in the game folders.`;
        case 'cant-tell':
            return status.reason;
    }
}
