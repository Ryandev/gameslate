import { z } from 'zod';
import { homeFolderProblem } from '../game-folders.js';
import {
    CREDIT_NAME_MAX,
    GAME_TITLE_MAX,
    NOT_PLAIN,
    plainText,
    PluginCreditsSchema,
} from './credits.js';
import { gamesFileGrants } from './file-grants.js';
import {
    everyFileProblems,
    filePatternProblem,
    filePatternsProblem,
    MAX_FILE_GRANTS,
    MAX_FILE_PATTERN_NAME,
    MAX_FILE_PATTERNS,
    MAX_FOLDER_CHARS,
} from './files.js';
import { guard } from '../guard.js';
import { DISC_REGION_FIELDS, DISC_REGION_SDK, discRegionIssues } from './disc-regions.js';
import { BuildVersionSchema } from '../unsupported-version.js';

/*
 * A plugin's manifest (docs/plugin-architecture.md): who it is, which contract it speaks, the
 * core versions it was tested with, its code file and that file's hash, and the games it covers.
 * The core refuses a plugin for another contract version or whose code doesn't match its hash.
 */

/**
 * The plugin contract this core speaks; a plugin built for another can't work.
 * 2: `code` is a sandbox script built with `exposeToHost`, and extractors are a separate file.
 * 3: asset extractors are a sandbox script (`assets`, `exposeAssetsToHost`). Since sdk 0.3.19 no
 *    plugin code runs outside the sandbox: `extract` is gone, and data from the web comes in as
 *    declared `downloads`.
 * 4: no `stats` bag in the state and no `chestFlag` / `gsFlag` on pins (a pin's `collectedBy`
 *    says when it's collected); `wrapperMayOmitStats` is
 *    `wrapperMayOmit: { counters, flagSets, flagSetPrefixes }`.
 * 5: each build says its `kind`: a `program` (matched by its build id) or an `image` read inside
 *    an emulator, pinned by its `sha1` as well as its header id (SETTINGS-48, 47).
 */
export const SDK_API = 5;

/** A plugin or game id. `constructor` passes it: records keyed by id use `Object.hasOwn`. */
export const PluginIdSchema = z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'plugin and game ids are lower-case words and dashes');
const Id = PluginIdSchema;

/* Variables a plugin may not name for a game's data folder (GAMEDIR-14): the process's own
 * places (`HOME`, `PWD`, `PATH`, the XDG and temp folders, the loader's) and anything whose name
 * says it holds a secret. Matched on the whole name or a part between underscores, so
 * `SHIP_HOME` passes and `HOME`, `MY_TOKEN` and `XDG_DATA_HOME` don't. */
const OWN_PLACES = new Set([
    'HOME',
    'USER',
    'USERNAME',
    'LOGNAME',
    'PATH',
    'PWD',
    'OLDPWD',
    'SHELL',
    'USERPROFILE',
    'HOMEPATH',
    'HOMEDRIVE',
    'ALLUSERSPROFILE',
    'GNUPGHOME',
    'APPDATA',
    'LOCALAPPDATA',
    'PROGRAMDATA',
    'APPIMAGE',
    'APPDIR',
    'DISPLAY',
]);
const OWN_FIRST_PARTS = ['XDG', 'LD', 'DYLD'];
const OWN_PREFIXES = ['TMP', 'TEMP'];
const SECRET_WORDS = [
    'TOKEN',
    'KEY',
    'SECRET',
    'PASS',
    'CRED',
    'AUTH',
    'COOKIE',
    'SESSION',
    'PRIVATE',
    'SSH',
    'GPG',
    'LOGIN',
    'ACCOUNT',
    'TICKET',
];

/** Why a game may not name this variable for its data folder (GAMEDIR-14), or null. */
export function dataFolderEnvProblem(name: string): string | null {
    const parts = name.split('_');
    if (
        OWN_PLACES.has(name) ||
        OWN_FIRST_PARTS.includes(parts[0] ?? '') ||
        OWN_PREFIXES.some(p => name.startsWith(p))
    )
        return "a variable holding one of the process's own places, not a game's folder";
    if (SECRET_WORDS.some(w => name.includes(w)))
        return 'a variable whose name says it holds a secret';
    return null;
}
/* a file next to the manifest, never a path out of the plugin's folder */
const FileName = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/, 'a plain file name');

/* characters a screen draws as nothing (U+3164, a variation selector), as FILES-27 refuses them */
const UNDRAWN = /\p{Default_Ignorable_Code_Point}/u;

/* A game folder under the player's home (`~/...`): SETTINGS-40, 41. It is shown to the player
 * in the lines of what a plugin reads, so it is one plain line (FILES-05). */
const HomeFolder = z
    .string()
    .max(MAX_FOLDER_CHARS)
    .superRefine((p, ctx) => {
        /* a character drawn as nothing makes two folders look like one (FILES-42) */
        const problem = NOT_PLAIN.test(p)
            ? 'a folder holding a control, format or line-break character'
            : UNDRAWN.test(p)
              ? "a folder holding a character that isn't drawn"
              : homeFolderProblem(p);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
    });

/**
 * Where to find the files an extractor builds from, offered to the player to pick from. Strict, as
 * the rest of the manifest: a core that dropped a key it didn't know would treat a `partial`
 * source as complete, and a build from it would wipe the maps other sources made (sdk 0.4.1 did).
 */
const InputLocation = z
    .object({
        label: z.string().min(1).max(100),
        folders: z.array(HomeFolder).min(1).max(20),
        /** folders inside the picked one whose files are inputs too, named `<subfolder>/<file>`
         * (e.g. a port's `mods`) */
        subfolders: z.array(FileName.max(MAX_FILE_PATTERN_NAME)).max(10).optional(),
        /** builds only some of the game's assets (icons from a cartridge, where maps need a port's
         * archive): a build from it adds to what other sources built and drops none of it */
        partial: z.boolean().optional(),
        /** the file types it takes (`.z64`): a folder holding none of them, such as an emulator
         * front-end's placeholder folder, isn't offered while another one holds some */
        extensions: z
            .array(z.string().regex(/^\.[a-z0-9]{1,8}$/, 'a lower-case extension, like .z64'))
            .min(1)
            .max(20)
            .optional(),
        /** the files its asset code reads, relative to the picked folder (`*.z64`,
         * `shipofharkinian.json`, `mods/*.o2r`): the only ones a build hands it, and what the
         * player is shown (FILES-01, 02). Replaces `subfolders` and `extensions`, which still
         * declare the same thing (FILES-12) */
        files: z
            .array(
                z.string().superRefine((p, ctx) => {
                    const problem = filePatternProblem(p);
                    if (problem) ctx.addIssue({ code: 'custom', message: `${p}: ${problem}` });
                }),
            )
            .min(1)
            .max(MAX_FILE_PATTERNS)
            .superRefine((ps, ctx) => {
                const problem = filePatternsProblem(ps);
                if (problem) ctx.addIssue({ code: 'custom', message: problem });
            })
            .optional(),
    })
    .strict()
    .refine(l => !l.files || (l.subfolders === undefined && l.extensions === undefined), {
        message: 'a location lists its files, or its subfolders and extensions, not both',
        path: ['files'],
    });

export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'a sha256 in lower-case hex');
const Sha256 = Sha256Schema;

/* An exact https URL, the same string a browser would show for it: no templates, no credentials,
 * so nothing but the manifest decides what is fetched. Whether the host is public is checked
 * when it is fetched (each redirect too). */
const DownloadUrl = z
    .string()
    .max(2000)
    .superRefine((raw, ctx) => {
        const problem = downloadUrlProblem(raw);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
    });

/** Why `raw` can't be a download's URL, or null. */
export function downloadUrlProblem(raw: string): string | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        /* Recovered: an unparseable URL is the problem this returns. */
        return 'not a URL';
    }
    if (url.protocol !== 'https:') return 'a download is fetched over https only';
    if (url.username || url.password) return 'a download URL carries no credentials';
    if (/[{}]|%7b|%7d/i.test(raw)) return 'a download URL is exact: no templates';
    if (url.href !== raw) return `a download URL is written exactly as ${url.href}`;
    return null;
}

/**
 * A file from the web an asset job needs (a port's source tarball at a pinned commit): the core fetches it
 * when a job runs, checks its sha256, caches it and hands it to the asset code as the input
 * `downloads/<id>`. Each one is a permission the player sees.
 */
export const PluginDownloadSchema = z
    .object({
        id: PluginIdSchema,
        url: DownloadUrl,
        sha256: Sha256,
    })
    .strict();
export type PluginDownload = z.infer<typeof PluginDownloadSchema>;

const DOWNLOADS_FOLDER = 'downloads/';

/** The input name a download reaches the asset code under. */
export const downloadInputName = (id: string): string => `${DOWNLOADS_FOLDER}${id}`;

/** The input name the game's registry manifest reaches the asset code under. */
export const REGISTRY_INPUT_NAME = 'registry/manifest.json';

/** Whether an input is one the core adds (a download, the registry manifest), not the player's
 * own file: code reading every picked file must leave these out. */
export const isCoreInput = (name: string): boolean =>
    name === REGISTRY_INPUT_NAME || name.startsWith(DOWNLOADS_FOLDER);

/** A sha1 in lower-case hex: how a game image a plugin reads is pinned (SETTINGS-49). */
export const Sha1Schema = z.string().regex(/^[0-9a-f]{40}$/, 'a sha1 in lower-case hex');

/**
 * A build of a game that the plugin's live code reads memory from: the id its source matches
 * (an ELF or PE build id, or an N64 ROM's code and version such as `CZLE.2`) and what the player
 * knows it as (the executable's file name, or the ROM's title). Each is a permission, keyed by
 * both, so a plugin that starts matching another process asks first ("Closing the sandbox" item 4).
 * The core refuses live code that matches a build its game doesn't list, and a game with live
 * code that lists none (SETTINGS-47).
 *
 * Since contract 5 it says its `kind` (SETTINGS-48): a `program`, a native binary matched by its
 * build id, or an `image`, a game read inside an emulator, matched by its header id and the
 * `sha1` of the image (an N64 ROM's in big-endian byte order, a PlayStation disc's data track).
 * Which emulators count is the core's console code, never the plugin's.
 */
export const GameBuildSchema = z
    .object({
        id: z
            .string()
            .regex(/^[A-Za-z0-9._-]{1,128}$/, 'a build id: letters, digits, ".", "_" or "-"'),
        name: z
            .string()
            .min(1)
            .max(100)
            /* shown to the player in a permission: one plain line */
            .regex(/^[^\p{Cc}]+$/u, 'a name without control characters'),
        /** every build says it; a contract-4 manifest, whose builds don't, is refused (SETTINGS-832) */
        kind: z.enum(['program', 'image']).optional(),
        /** an image's sha1 (contract 5); a program has none */
        sha1: Sha1Schema.optional(),
        /** an image dumped more than one way, each dump someone checked: any of them is the image
         * (SETTINGS-827); in place of `sha1`, never beside it */
        sha1s: z.array(Sha1Schema).min(1).max(20).optional(),
        /** the game's version this build is ("9.1.2"), shown to the player as one of the versions
         * that work when another is found (SHELL-34), and the first-time read question's Build line
         * when given, in place of the name (SETTINGS-621); never read as anything else */
        version: BuildVersionSchema.optional(),
        /** a Unity program's: the sha1 of each `<program>_Data/Managed/Assembly-CSharp.dll` it was
         * checked on, since the program itself can be the same in many games (MONO-01) */
        gameCodeSha1: z.array(Sha1Schema).min(1).max(20).optional(),
    })
    .strict()
    .refine(b => b.gameCodeSha1 === undefined || b.kind === 'program', {
        message: 'only a program build has game code beside it',
        path: ['gameCodeSha1'],
    })
    .refine(b => (b.sha1 === undefined && b.sha1s === undefined) || b.kind === 'image', {
        message: 'only an image build has a sha1',
        path: ['sha1'],
    })
    .refine(b => b.kind !== 'image' || b.sha1 !== undefined || b.sha1s !== undefined, {
        message: 'an image build is pinned by its sha1',
        path: ['sha1'],
    })
    .refine(b => b.sha1 === undefined || b.sha1s === undefined, {
        message: 'an image build lists exactly one of sha1 and sha1s',
        path: ['sha1s'],
    })
    .refine(b => b.sha1s === undefined || new Set(b.sha1s).size === b.sha1s.length, {
        message: 'a sha1 is listed twice',
        path: ['sha1s'],
    });
export type GameBuild = z.infer<typeof GameBuildSchema>;

const CodeFile = z.object({
    file: FileName,
    sha256: Sha256,
});

/** How many WebAssembly modules one plugin may bundle (each gets its own capped memory). */
export const MAX_WASM_MODULES = 4;

/**
 * A WebAssembly module the plugin bundles ("Closing the sandbox" item 3): its code calls the
 * module's exports through `wasmModule(file)` and the core runs it with no imports but the
 * sandbox's allow-list (src/host/wasm-host.ts).
 */
export const WasmFileSchema = z
    .object({
        file: FileName.regex(/\.wasm$/, 'a WebAssembly module is a .wasm file'),
        sha256: Sha256,
    })
    .strict();

/** A version's parts are up to 9 digits (a date such as 20261226 fits): a longer one is no version,
 * and would turn to Infinity in a compare and into a long line in a refusal. */
export const VERSION_PATTERN = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

/** major.minor.patch, the only form `compareVersions` orders. */
export const PluginVersionSchema = z
    .string()
    .regex(VERSION_PATTERN, 'version is major.minor.patch (each up to 9 digits)');

/** The first sdk whose core reads `minSdk`: an older core refuses a manifest carrying the key (its
 * schema is strict), and a core with it already has every older feature, so a lower value can
 * only lock out cores that would have loaded the plugin (SETTINGS-65). */
export const MIN_SDK_FLOOR = '0.14.0';

const atLeastFloor = (version: string): boolean => atLeast(version, MIN_SDK_FLOOR);

/* whether major.minor.patch `version` is `floor` or later; no version is not */
function atLeast(version: string | undefined, floor: string): boolean {
    if (version === undefined) return false;
    const have = version.split('.').map(Number);
    const want = floor.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        const d = (have[i] ?? 0) - (want[i] ?? 0);
        if (d !== 0) return d > 0;
    }
    return true;
}

/** The release zip a published manifest names: its URL (absolute, or relative to the URL the
 * player gave for the manifest, as `mabel-plugin build --release` writes it) and its sha256. */
export const PluginBundleSchema = z.object({
    url: z.string().min(1).max(2000),
    sha256: Sha256,
});
export type PluginBundle = z.infer<typeof PluginBundleSchema>;

export const PluginManifestSchema = z
    .object({
        id: Id,
        /* shown as a heading in About (#32): one plain line */
        name: plainText(CREDIT_NAME_MAX),
        /** who made the plugin, shown above its credits */
        author: plainText(CREDIT_NAME_MAX).optional(),
        version: PluginVersionSchema,
        sdkApi: z.number().int().positive(),
        /** core versions it was tested with; outside them it still loads, with a warning */
        testedWith: z.array(z.string()).default([]),
        /** the oldest core sdk whose features the plugin uses, declared only when it uses one
         * added in that version (never stamped by the builder); an older core refuses the plugin
         * (SETTINGS-65, 66) */
        minSdk: PluginVersionSchema.refine(
            atLeastFloor,
            `minSdk is for features added in ${MIN_SDK_FLOOR} or later: a lower one only locks out cores that would load the plugin`,
        ).optional(),
        /** the live code (packs and memory sources), run in the core's sandbox */
        code: CodeFile,
        /** asset extractors, run in the core's sandbox by extraction jobs */
        assets: CodeFile.optional(),
        /** WebAssembly modules the live and asset code may call, pinned like the code files */
        wasm: z
            .array(WasmFileSchema)
            .max(MAX_WASM_MODULES)
            .refine(
                ws => new Set(ws.map(w => w.file)).size === ws.length,
                'each WebAssembly file is listed once',
            )
            .optional(),
        games: z
            .array(
                z
                    .object({
                        id: Id,
                        /* shown in the stopped line (REPORTS-30): one plain line */
                        title: plainText(GAME_TITLE_MAX),
                        /** short names a player may type for it (`mabel extract-assets oot`) */
                        aliases: z.array(Id).max(5).optional(),
                        /** the name of an environment variable the running game's own process
                         * may hold the folder of its data in (GAMEDIR-01): a name only, never a
                         * path; the PC reads the value from the process and judges it */
                        dataFolderEnv: z
                            .string()
                            .regex(/^[A-Z][A-Z0-9_]{0,63}$/, 'an upper-case variable name')
                            .superRefine((name, ctx) => {
                                const problem = dataFolderEnvProblem(name);
                                if (problem) ctx.addIssue({ code: 'custom', message: problem });
                            })
                            .optional(),
                        /** where the player's own files for asset extraction usually are */
                        inputs: z.array(InputLocation).default([]),
                        /** files from the web its asset code reads (fetched only when a job runs) */
                        downloads: z
                            .array(PluginDownloadSchema)
                            .max(20)
                            .refine(
                                ds => new Set(ds.map(d => d.id)).size === ds.length,
                                "a game's download ids are unique",
                            )
                            .default([]),
                        /** the first plugin version whose built maps and pictures for this game come
                         * out as this version's do: raised only by a release that changes them,
                         * so a text-only release asks nobody to rebuild (SETTINGS-151). A number
                         * to compare, nothing shown. */
                        mapsSince: PluginVersionSchema.optional(),
                        /** the builds its live code reads memory from: required of a game its
                         * live code reads (SETTINGS-47, checked against the code at load) */
                        builds: z
                            .array(GameBuildSchema)
                            .max(50)
                            .refine(
                                bs => new Set(bs.map(b => b.id)).size === bs.length,
                                "a game's build ids are unique",
                            )
                            .optional(),
                        ...DISC_REGION_FIELDS,
                    })
                    /* a misspelt key (`download`) is refused, not dropped with what it declared */
                    .strict(),
            )
            .min(1),
        /** only in a published manifest (`manifest.json` beside the release zip, which a player adds
         * by URL): the zip it describes. The manifest inside the zip has none, since it can't carry
         * its own zip's hash. */
        bundle: PluginBundleSchema.optional(),
        /** who made what the plugin is built on (decomps, TAS movies, emulators, map and cheat
         * sources, asset packs), shown in Settings and About; required from the next contract */
        credits: PluginCreditsSchema.optional(),
    })
    /* strict: a key this core doesn't know (an older contract's `extract`, code that ran outside
     * the sandbox) is refused, not silently dropped */
    .strict()
    .refine(m => m.assets || m.games.every(g => g.downloads.length === 0), {
        message: 'downloads are read only by asset code: a plugin with downloads needs assets',
        path: ['games'],
    })
    .superRefine((m, ctx) => {
        const problem = buildKindProblem(m.sdkApi, m.games);
        if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['games'] });
        /* the player's yes carries every pair back, and the record keeps them (FILES-07) */
        if (gamesFileGrants(m.games).length > MAX_FILE_GRANTS)
            ctx.addIssue({
                code: 'custom',
                message: `more than ${MAX_FILE_GRANTS} folder and file pairs across its locations`,
                path: ['games'],
            });
        const usesFiles = m.games.some(g => g.inputs.some(i => i.files !== undefined));
        /* an older core's strict build schema refuses the key, and the author is never told why */
        const labelsBuilds = m.games.some(g => (g.builds ?? []).some(b => b.version !== undefined));
        if (labelsBuilds && !atLeast(m.minSdk, BUILD_VERSION_SDK))
            ctx.addIssue({
                code: 'custom',
                message: `a build's version needs minSdk ${BUILD_VERSION_SDK} or later`,
                path: ['minSdk'],
            });
        everyFileProblems(m.games, ctx, atLeast(m.minSdk, NO_EVERY_FILE_SDK));
        if (usesFiles && !atLeast(m.minSdk, FILES_SDK))
            ctx.addIssue({
                code: 'custom',
                message: `a location listing its files needs minSdk ${FILES_SDK} or later`,
                path: ['minSdk'],
            });
        for (const [i, g] of m.games.entries()) {
            /* a malformed one is already refused by its own schema, and isn't echoed here */
            if (
                g.mapsSince !== undefined &&
                PluginVersionSchema.safeParse(g.mapsSince).success &&
                !atLeast(m.version, g.mapsSince)
            )
                ctx.addIssue({
                    code: 'custom',
                    message: `${g.id}'s mapsSince ${g.mapsSince} is later than the plugin's ${m.version}`,
                    path: ['games', i, 'mapsSince'],
                });
        }
        if (m.games.some(g => g.mapsSince !== undefined) && !atLeast(m.minSdk, MAPS_SINCE_SDK))
            ctx.addIssue({
                code: 'custom',
                message: `a game's mapsSince needs minSdk ${MAPS_SINCE_SDK} or later`,
                path: ['minSdk'],
            });
        sha1sNeedTheirSdk(m, ctx);
        discRegionIssues(m.games, atLeast(m.minSdk, DISC_REGION_SDK)).forEach(issue =>
            ctx.addIssue({ code: 'custom', ...issue }),
        );
        const pinsGameCode = m.games.some(g => g.builds?.some(b => b.gameCodeSha1 !== undefined));
        if (pinsGameCode && !atLeast(m.minSdk, GAME_CODE_SDK))
            ctx.addIssue({
                code: 'custom',
                message: `a build with gameCodeSha1 needs minSdk ${GAME_CODE_SDK} or later`,
                path: ['minSdk'],
            });
    });

/** The sdk from which a manifest (by its `minSdk`) may not ask for every file of a folder
 * (FILES-45, FILES-46, #1182). A plugin made for an older sdk still loads (FILES-47). Written
 * before that version is out. */
export const NO_EVERY_FILE_SDK = '0.62.0';

/** The sdk whose core first reads a game's `mapsSince` (SETTINGS-151); an older core's strict
 * schema refuses the key. */
export const MAPS_SINCE_SDK = '0.44.0';

/** The sdk whose core first takes a WebAssembly module importing from the project's new name
 * (BRAND-09). The manifest can't show what a module imports, so `mabel-plugin validate` asks for
 * it, not this schema. Written before that version is out: validate.test.ts fails if it ships as
 * another. */
export const MABEL_IMPORT_SDK = '0.54.0';

/* a manifest listing `sha1s` says the minSdk that reads them (SETTINGS-827) */
function sha1sNeedTheirSdk(
    m: {
        minSdk?: string | undefined;
        games: ReadonlyArray<{ builds?: readonly GameBuild[] | undefined }>;
    },
    ctx: z.RefinementCtx,
): void {
    const lists = m.games.some(g => g.builds?.some(b => b.sha1s !== undefined));
    if (lists && !atLeast(m.minSdk, SHA1S_SDK))
        ctx.addIssue({
            code: 'custom',
            message: `a build with sha1s needs minSdk ${SHA1S_SDK} or later`,
            path: ['minSdk'],
        });
}

/** The sdk whose core first reads an image build's `sha1s` (SETTINGS-827); an older core's strict
 * schema refuses the key. Written before that version is out, like `MABEL_IMPORT_SDK`. */
export const SHA1S_SDK = '0.54.0';

/** The sdk whose core first reads a written hint's `requires.when` (CHAT-32, CHAT-35). An older
 * core drops the field, so a hint that lists places would show at the wrong moment; a plugin whose
 * hints use it sets `minSdk` this high, and `mabel-plugin validate` asks for it. Written before
 * that version is out: plugin-registry.test.ts fails if it ships as another. */
export const HINT_WHEN_SDK = '0.62.0';

/** The sdk whose core first checks a build's `gameCodeSha1` (MONO-01). */
export const GAME_CODE_SDK = '0.29.0';

/** The sdk whose core first reads a location's `files` (FILES-12). */
export const FILES_SDK = '0.15.0';

/** The sdk whose core first reads a build's `version`, the label shown as a version that works
 * (SHELL-34): a core without it refuses the whole manifest. */
export const BUILD_VERSION_SDK = '0.31.0';

export type PluginManifest = z.infer<typeof PluginManifestSchema>;

/* Every build says its kind. One that says none is a contract-4 build, which a core no longer
 * takes: its permission key would be its name alone, which a contract-5 name can imitate
 * (SETTINGS-832). */
function buildKindProblem(
    sdkApi: number,
    games: ReadonlyArray<{ id: string; builds?: readonly GameBuild[] | undefined }>,
): string | null {
    const builds = games.flatMap(g => (g.builds ?? []).map(b => ({ game: g.id, ...b })));
    const kindless = builds.find(b => b.kind === undefined);
    if (!kindless) return null;
    /* an older plugin is told its contract, as the load's own check says it, not a build's field */
    return sdkApi === SDK_API
        ? `${kindless.game} build ${kindless.id} doesn't say its kind ("program" or "image")`
        : `built for plugin contract ${sdkApi}, this core speaks ${SDK_API}`;
}

/** How the core matches a build (SETTINGS-48): a program by its build id; an image by its
 * header id and sha1. */
export type BuildPin =
    | { kind: 'program'; gameCodeSha1?: readonly string[] }
    | { kind: 'image'; sha1s: readonly string[] };

export function buildPin(build: GameBuild): BuildPin {
    switch (build.kind) {
        case 'program':
            return {
                kind: 'program',
                ...(build.gameCodeSha1 ? { gameCodeSha1: build.gameCodeSha1 } : {}),
            };
        case 'image': {
            /* GameBuildSchema refuses an image build with neither */
            const sha1s = build.sha1s ?? (build.sha1 === undefined ? undefined : [build.sha1]);
            guard(sha1s !== undefined, `image build ${build.id} has no sha1`);
            return { kind: 'image', sha1s };
        }
        case undefined:
            /* the manifest's own check (buildKindProblem) refuses a build that says no kind */
            throw new TypeError(`build ${build.id} says no kind`);
    }
}
