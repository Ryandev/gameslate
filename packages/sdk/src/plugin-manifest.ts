import { z } from 'zod';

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
 */
export const SDK_API = 4;

/** A plugin or game id. `constructor` passes it: records keyed by id use `Object.hasOwn`. */
export const PluginIdSchema = z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'plugin and game ids are lower-case words and dashes');
const Id = PluginIdSchema;
/* a file next to the manifest, never a path out of the plugin's folder */
const FileName = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/, 'a plain file name');

/* Hidden folders where games live; any other (`~/.ssh`, `~/.config/gameslate` with the
 * player's pins and notes) is refused, since a sandboxed plugin can read every file in an offered folder and show
 * it in what it builds. */
const GAME_DOT_FOLDERS = ['~/.var/app/', '~/.local/share/', '~/.steam/'];
const OWN_FOLDER = '~/.local/share/gameslate';

/** Why a manifest may not offer `folder`, or null. */
export function homeFolderProblem(folder: string): string | null {
    if (!/^~\/[^\0]+$/.test(folder)) return 'a folder under the home directory, starting with ~/';
    const parts = folder.split('/');
    if (parts.includes('..') || parts.includes('.')) return 'no "." or ".." in folders';
    const prefix = GAME_DOT_FOLDERS.find(p => folder.startsWith(p));
    const rest = prefix ? folder.slice(prefix.length) : folder.slice(2);
    if (rest === '' || rest.split('/').some(p => p.startsWith('.')))
        return `a game's folder: no hidden folders except under ${GAME_DOT_FOLDERS.join(', ')}`;
    if (`${folder}/`.startsWith(`${OWN_FOLDER}/`)) return "not GameSlate's own folder";
    return null;
}

/* A folder under the player's home (`~/...`) that a game's files may be in. */
const HomeFolder = z.string().superRefine((p, ctx) => {
    const problem = homeFolderProblem(p);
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
        subfolders: z.array(FileName).max(10).optional(),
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
    })
    .strict();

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

/**
 * A build of a game that the plugin's live code reads memory from: the id its source matches
 * (an ELF or PE build id, or an N64 ROM's code and version such as `CZLE.2`) and what the player
 * knows it as (the executable's file name, or the ROM's title). Each is a permission, keyed by
 * both, so a plugin that starts matching another process asks first ("Closing the sandbox" item 4).
 * When a game lists its builds, the core refuses live code that matches one it doesn't list.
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
    })
    .strict();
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

/** major.minor.patch, the only form `compareVersions` orders. */
export const PluginVersionSchema = z
    .string()
    .regex(/^\d+\.\d+\.\d+$/, 'version is major.minor.patch');

/** The release zip a published manifest names: its URL (absolute, or relative to the URL the
 * player gave for the manifest, as `gameslate-plugin build --release` writes it) and its sha256. */
export const PluginBundleSchema = z.object({
    url: z.string().min(1).max(2000),
    sha256: Sha256,
});
export type PluginBundle = z.infer<typeof PluginBundleSchema>;

export const PluginManifestSchema = z
    .object({
        id: Id,
        name: z.string().min(1),
        version: PluginVersionSchema,
        sdkApi: z.number().int().positive(),
        /** core versions it was tested with; outside them it still loads, with a warning */
        testedWith: z.array(z.string()).default([]),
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
                        title: z.string().min(1),
                        /** short names a player may type for it (`gameslate extract-assets oot`) */
                        aliases: z.array(Id).max(5).optional(),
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
                        /** the builds its live code reads memory from. Absent in manifests from
                         * before sdk 0.3.21: then the permission names only the game. */
                        builds: z
                            .array(GameBuildSchema)
                            .max(50)
                            .refine(
                                bs => new Set(bs.map(b => b.id)).size === bs.length,
                                "a game's build ids are unique",
                            )
                            .optional(),
                    })
                    /* a misspelt key (`download`) is refused, not dropped with what it declared */
                    .strict(),
            )
            .min(1),
        /** only in a published manifest (`manifest.json` beside the release zip, which a player adds
         * by URL): the zip it describes. The manifest inside the zip has none, since it can't carry
         * its own zip's hash. */
        bundle: PluginBundleSchema.optional(),
    })
    /* strict: a key this core doesn't know (an older contract's `extract`, code that ran outside
     * the sandbox) is refused, not silently dropped */
    .strict()
    .refine(m => m.assets || m.games.every(g => g.downloads.length === 0), {
        message: 'downloads are read only by asset code: a plugin with downloads needs assets',
        path: ['games'],
    });
export type PluginManifest = z.infer<typeof PluginManifestSchema>;
