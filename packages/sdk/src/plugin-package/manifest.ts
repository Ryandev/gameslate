import type { z } from 'zod';
import type { GameBuild } from './manifest-schema.js';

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
/* characters a screen draws as nothing (U+3164, a variation selector), as FILES-27 refuses them */
export const UNDRAWN = /\p{Default_Ignorable_Code_Point}/u;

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

const DOWNLOADS_FOLDER = 'downloads/';

/** The input name a download reaches the asset code under. */
export const downloadInputName = (id: string): string => `${DOWNLOADS_FOLDER}${id}`;

/** The input name the game's registry manifest reaches the asset code under. */
export const REGISTRY_INPUT_NAME = 'registry/manifest.json';

/** Whether an input is one the core adds (a download, the registry manifest), not the player's
 * own file: code reading every picked file must leave these out. */
export const isCoreInput = (name: string): boolean =>
    name === REGISTRY_INPUT_NAME || name.startsWith(DOWNLOADS_FOLDER);

/** How many WebAssembly modules one plugin may bundle (each gets its own capped memory). */
export const MAX_WASM_MODULES = 4;

/** A version's parts are up to 9 digits (a date such as 20261226 fits): a longer one is no version,
 * and would turn to Infinity in a compare and into a long line in a refusal. */
export const VERSION_PATTERN = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

/** The first sdk whose core reads `minSdk`: an older core refuses a manifest carrying the key (its
 * schema is strict), and a core with it already has every older feature, so a lower value can
 * only lock out cores that would have loaded the plugin (SETTINGS-65). */
export const MIN_SDK_FLOOR = '0.14.0';

export const atLeastFloor = (version: string): boolean => atLeast(version, MIN_SDK_FLOOR);

/* whether major.minor.patch `version` is `floor` or later; no version is not */
export function atLeast(version: string | undefined, floor: string): boolean {
    if (version === undefined) return false;
    const have = version.split('.').map(Number);
    const want = floor.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        const d = (have[i] ?? 0) - (want[i] ?? 0);
        if (d !== 0) return d > 0;
    }
    return true;
}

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
export function sha1sNeedTheirSdk(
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
export const HINT_WHEN_SDK = '0.63.0';

/** The sdk whose core first checks a build's `gameCodeSha1` (MONO-01). */
export const GAME_CODE_SDK = '0.29.0';

/** The sdk whose core first reads a location's `files` (FILES-12). */
export const FILES_SDK = '0.15.0';

/** The sdk whose core first reads a build's `version`, the label shown as a version that works
 * (SHELL-34): a core without it refuses the whole manifest. */
export const BUILD_VERSION_SDK = '0.31.0';

/* Every build says its kind. One that says none is a contract-4 build, which a core no longer
 * takes: its permission key would be its name alone, which a contract-5 name can imitate
 * (SETTINGS-832). */
export function buildKindProblem(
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

export { buildPin, type BuildPin } from './build-pin.js';
