import path from 'node:path';
import createDebug from 'debug';
import {
    forbiddenFolderProblem,
    declaredFiles,
    GAME_FOLDERS_IN_HOME,
    isWithin,
    judgeFolder,
    patternSubfolders,
    STEAM_GAMES_IN_LIBRARY,
    type FolderVerdict,
    type GameFolderRoots,
    type NeverReadable,
    type PluginManifest,
} from '@gameslate/sdk';
import type { FolderDisk } from './folder-disk.js';
import { codeOf, posixHost, UnreadablePath, type FolderHost } from './folder-host.js';
import type { Check, Offer, Scope } from './running-folders.js';
import { steamInstallProblem } from './steam-installs.js';
import { isWindowsPath, windowsHost, windowsShown } from './windows-rule.js';
import { thisPcKnownFolders, type KnownFoldersState } from './windows-known-folders.js';

export { realFolder, UnreadablePath, type FolderHost } from './folder-host.js';

/*
 * The folders a plugin may read, on this PC (SETTINGS-40..43, WINDOWS-01..10): the sdk's rule
 * (game-folders.ts) over real paths, in the form it judges (folder-host.ts). Links and `..` are followed first, so a game folder that leads to `~/.ssh` is
 * judged as `~/.ssh`; the game folders, Steam libraries and never-readable places are resolved
 * the same way. Plugins can't write files (their code runs sandboxed with no file access), so
 * the links judged here are the player's own.
 */

/** The rule's roots on this PC, in the form the sdk's rule judges (`host.ruleForm`), with the
 * ones it had to leave out and why. */
export interface PcGameFolders extends GameFolderRoots {
    /** game folders, Steam libraries and `libraryfolders.vdf` files that couldn't be read, or
     * game folders leading somewhere no plugin may read, as this system writes them: left out,
     * the reason kept for the plugin that asks for one */
    dropped: ReadonlyArray<{ folder: string; reason: string }>;
    /** the home folder as this system writes it, resolved: manifests' `~/…` expand to it, and
     * screens name paths from it (on Linux, `home` itself) */
    homePath: string;
    /** how this system resolves and names paths (folder-host.ts) */
    host: FolderHost;
    /** why no folder is offered for map builds now (Windows hasn't said where the player's own
     * files are, FILES-19), or null */
    buildFoldersProblem: string | null;
    /** the disk as one look at the folders sees it, each thing asked once (`seenOnce`); absent:
     * asked every time */
    disk?: FolderDisk;
    /** the folders the player agreed to build a running game's maps from (GAMEDIR-08) */
    running?: RunningFolderSource;
}

/** What the folder rule asks of the record of agreed folders (running-folders.ts). */
export interface RunningFolderSource {
    /** GameSlate's own config folder, which nothing offered may be or hold (GAMEDIR-04) */
    readonly ownFolder: string;
    /** the real folders agreed for a plugin's game; none while the record can't be read */
    agreed(pluginId: string, gameId: string): string[];
    /** the files an agreed folder was agreed for, for a plugin's game (GAMEDIR-45): none for one
     * agreed before they were kept */
    agreedFiles(pluginId: string, gameId: string, dir: string): string[];
    /** the real folders the player said no to for a plugin's game; none while the record can't be
     * read (SETTINGS-712) */
    declined(pluginId: string, gameId: string): string[];
    /** the real folders agreed for any game of a plugin (the file review names them, GAMEDIR-15) */
    agreedBy(pluginId: string): string[];
    /** the name the page and the blocks know a folder by: it carries no path (GAMEDIR-07) */
    aliasOf(dir: string): string;
    /** the real folder an alias names, from any game's agreements, or null */
    resolve(alias: string): string | null;
    /** as `resolve`, and the unsalted name an older build saved in a block (GAMEDIR-44) */
    resolveSaved(name: string): string | null;
    /** forgets every folder agreed or declined for a game; throws while the record can't be used (SETTINGS-272) */
    forgetGame(gameId: string): void;
    /** why nothing is offered from the record, or null (GAMEDIR-11) */
    problem(): string | null;
    /** `work` with the record read once for all it asks: it asks for every game and folder. */
    onOneRead<T>(work: () => T): T;
    /** a text that differs whenever what the record holds, or what the PC found a game running
     * from, differs: kept folder checks are good for as long as it is the same (SETTINGS-643) */
    stamp(): string;
    /** a game's process was matched: looks where it runs from (GAMEDIR-01, 02) */
    seen(game: PluginManifest['games'][number], pid: number): void;
    /** a PC game's run may be read: the folder of the path the daemon checked (GAMEDIR-40) */
    seenRun(game: PluginManifest['games'][number], exePath: string): void;
    /** forgets what was agreed for a plugin, with its file grants (GAMEDIR-15); throws while the
     * record can't be read or written */
    forgetPlugin(pluginId: string): void;
    /** the game stopped: its folder is no longer offered (GAMEDIR-02) */
    gone(gameId: string): void;
    /** the first folder the PC found a game running from that is still one to offer, or the
     * candidates the rule refused, with why (GAMEDIR-07) */
    offer(scope: Scope, pc: PcGameFolders, check: (dir: string) => Check): Offer;
    /** the player's answer to an offer (GAMEDIR-08): a reason when it isn't recorded */
    answer(
        scope: Scope,
        reply: { id: string; use: boolean },
        pc: PcGameFolders,
        check: (dir: string) => Check,
    ): string | null;
}

const debug = createDebug('gameslate:folders');

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The folder rule's view of the system the daemon runs on. */
export const hostFolders = (
    platform: NodeJS.Platform = process.platform,
    env: NodeJS.ProcessEnv = process.env,
    known: () => KnownFoldersState = () => thisPcKnownFolders.current(),
): FolderHost => (platform === 'win32' ? windowsHost(env, undefined, known) : posixHost);

/** Asks Windows again where the player's own files and Steam are (FILES-19): at the start and
 * before each map build. Nothing to ask elsewhere. */
export const refreshKnownFolders = (platform: NodeJS.Platform = process.platform): Promise<void> =>
    platform === 'win32' ? thisPcKnownFolders.refresh() : Promise.resolve();

/** The library paths in Steam's `libraryfolders.vdf` (a KeyValues text file; keys match in any
 * case). */
export function steamLibraryPaths(vdf: string): string[] {
    return [...vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/gi)].map(m =>
        (m[1] ?? '').replace(/\\(.)/g, '$1'),
    );
}

type Dropped = Array<{ folder: string; reason: string }>;

/* Steam keeps the list in steamapps/. Its copy in config/ is never read: config/ holds Steam's
 * logins, a never-readable place (sdk neverReadableIn) that the systemd unit hides. No file: no
 * Steam there, which is expected. A file that can't be read, or lists no library, is left out
 * and said. */
function vdfLibraries(
    install: string,
    host: FolderHost,
    drop: (folder: string, reason: string) => void,
    log: (line: string) => void,
): string[] {
    return ['steamapps'].flatMap(d => {
        const file = host.join(install, d, 'libraryfolders.vdf');
        let text: string;
        try {
            text = host.readText(file);
        } catch (e) {
            /* Recovered: a missing file has no folders; an unreadable one is dropped with its
             * reason said, so the rest still load */
            if (codeOf(e) === 'ENOENT') return [];
            drop(file, `can't be read (${codeOf(e)})`);
            return [];
        }
        const paths = steamLibraryPaths(text);
        if (paths.length === 0)
            log(`[plugins] Steam's library list ${file} names no library ("path"): left out`);
        return paths;
    });
}

/** The game folders, Steam libraries and never-readable places on this PC, each resolved and
 * in the rule's form. One that can't be read is dropped with the reason, as is a game folder
 * leading to the home folder or a never-readable place: one bad folder never stops the daemon. */
export function gameFolderRoots(
    homeDir: string,
    log: (line: string) => void,
    host: FolderHost = hostFolders(),
    running?: RunningFolderSource,
): PcGameFolders {
    const dropped: Dropped = [];
    let home = homeDir;
    /* the journal gets full paths; the reason kept for screens names them as `shown` does */
    const drop = (folder: string, reason: string, detail = reason) => {
        dropped.push({ folder, reason });
        log(`[plugins] left out of the game folders: ${folder}: ${detail}`);
    };
    const resolve = (folder: string): string | null => {
        try {
            return host.realFolder(folder);
        } catch (e) {
            /* Recovered: a folder that cannot be resolved is dropped with its reason said, so
             * the caller skips it (null) */
            drop(folder, unreadableText(e, home), message(e));
            return null;
        }
    };
    home = resolve(homeDir) ?? homeDir;
    const rule = (p: string) => host.ruleForm(p);
    const installs = host.steamInstalls(home);
    const listed = installs.flatMap(i => vdfLibraries(i, host, drop, log));
    const libraries = [...installs, ...listed].flatMap(l => {
        const real = resolve(l);
        return real === null ? [] : [rule(real)];
    });
    const written = host.neverReadable(home);
    /* a link can move a never-readable place into a game folder: judge both forms */
    const moved = written.flatMap((n): NeverReadable[] => {
        const real = resolve(n.folder);
        return real && real !== n.folder ? [{ folder: real, what: n.what }] : [];
    });
    const never = [...written, ...moved].map(n => ({ folder: rule(n.folder), what: n.what }));
    const ruleHome = rule(home);
    const folders = GAME_FOLDERS_IN_HOME.flatMap(f => {
        const asWritten = host.join(home, f);
        const real = resolve(asWritten);
        if (real === null) return [];
        const why = rootProblem(rule(asWritten), rule(real), { home: ruleHome, never }, host);
        if (why) drop(real, `leads where no plugin may read: ${why}`);
        return why ? [] : [rule(real)];
    });
    return {
        home: ruleHome,
        folders: [...new Set(folders)],
        steamLibraries: [...new Set(libraries)],
        never,
        dropped,
        homePath: home,
        host,
        buildFoldersProblem: host.buildFoldersProblem(),
        ...(running ? { running } : {}),
    };
}

/* Why no plugin may read `folder` (rule form) whatever the game folders are: by its names on
 * this system (a Steam folder anywhere on Windows), or by the sdk's rule (SETTINGS-41). */
function forbiddenProblem(
    folder: string,
    roots: Pick<GameFolderRoots, 'home' | 'never'>,
    host: FolderHost,
): string | null {
    return forbiddenFolderProblem(folder, roots) ?? host.namedProblem(folder);
}

/* Why a game folder (as written, and where it leads, both in rule form) is no game folder: it
 * is or holds the home folder; it lies in a never-readable place; or a link put it in a hidden
 * part of the home folder (~/.local, ~/.config, ~/.var), where everything the never-readable
 * list doesn't name (a messenger's or a password manager's data) would become readable. One
 * that only holds a never-readable place outside those (Steam linked into ~/Games) stays, the
 * place refused in it. */
function rootProblem(
    asWritten: string,
    real: string,
    roots: Pick<GameFolderRoots, 'home' | 'never'>,
    host: FolderHost,
): string | null {
    const { home, never } = roots;
    if (isWithin(home, real)) return forbiddenProblem(real, roots, host);
    const inNever = never.find(n => isWithin(real, n.folder));
    if (inNever) return `that's ${inNever.what}`;
    const named = host.namedProblem(real);
    if (named) return named;
    const hidden =
        isWithin(real, home) &&
        real
            .slice(home.length + 1)
            .split('/')
            .some(p => p.startsWith('.'));
    return hidden && real !== asWritten
        ? 'a link puts it in a hidden part of your home folder'
        : null;
}

/** How a path is named on a screen: `~/…` in the home folder, else only its last part, so the
 * PC's other paths (a mount point, a user name) stay in the journal. `folder` and `home` are as
 * the system writes them (WINDOWS-08). */
export function shown(folder: string, home: string): string {
    if (isWindowsPath(home)) return windowsShown(folder, home);
    if (isWithin(folder, home)) return `~${folder.slice(home.length)}`;
    return folder === '/' ? '/' : `…/${path.basename(folder)}`;
}

/** Why a path can't be read, for a screen. */
export function unreadableText(e: unknown, home: string): string {
    return e instanceof UnreadablePath
        ? `can't be read: ${shown(e.at, home)} (${e.why})`
        : message(e);
}

/** Where a folder name came from: a device's request or answer (this start's alias only,
 * GAMEDIR-30), or `reading-blocks.json` (which may hold an older build's unsalted name, GAMEDIR-44). */
export type FolderNameSource = 'device' | 'saved';

/** `resolvedFolder` as the one function the blocks take: a name they hold is read as saved. */
export const folderResolver =
    (pc: PcGameFolders) =>
    (folder: string, source?: FolderNameSource): string =>
        resolvedFolder(folder, pc, source);

/** How a real folder is named to a device: this start's alias when agreed folders are kept, else
 * its screen form. Never the path (GAMEDIR-07). */
export const nameOnScreen = (dir: string, pc: PcGameFolders): string =>
    pc.running ? pc.running.aliasOf(dir) : shown(dir, pc.homePath);

/** The path a folder's name stands for: a `~/…` one in the home folder, any other as it is. */
export const writtenPath = (folder: string, home: string): string =>
    folder.startsWith('~') ? expandHome(folder, home) : folder;

/** A `~/…` folder's real path (links followed); the name as written when it can't be resolved
 * (it doesn't exist, or can't be read): then only the same name is the same folder. */
export function resolvedFolder(
    folder: string,
    pc: PcGameFolders,
    source: FolderNameSource = 'device',
): string {
    try {
        if (folder.startsWith('@')) {
            const known =
                source === 'saved' ? pc.running?.resolveSaved(folder) : pc.running?.resolve(folder);
            return known ?? folder;
        }
        return pc.host.realFolder(writtenPath(folder, pc.homePath));
    } catch (e) {
        /* Recovered: no real path to compare, so the name as written stands for it */
        void e;
        return folder;
    }
}

/** The real folder a `~/…` name reaches through a link, or null when the name is the folder's own
 * or can't be followed. A block is saved under both, so it holds when the link goes or is moved
 * (SETTINGS-297). */
export function linkTarget(folder: string, pc: PcGameFolders): string | null {
    if (!folder.startsWith('~/')) return null;
    try {
        const real = pc.host.realFolder(writtenPath(folder, pc.homePath));
        /* `homePath` is already the home folder's real path */
        const own = pc.host.ruleForm(expandHome(folder, pc.homePath));
        return pc.host.ruleForm(real) === own ? null : real;
    } catch (e) {
        /* Recovered: a name that leads nowhere now has no other folder to block */
        void e;
        return null;
    }
}

/** A manifest's `~/...` folder as an absolute path in `home`, as the system writes it. */
export const expandHome = (folder: string, home: string): string =>
    isWindowsPath(home) ? path.win32.join(home, folder.slice(2)) : path.join(home, folder.slice(2));

/** What may be done with a manifest folder (SETTINGS-43): read it (its real path); not offer it,
 * since it leads elsewhere (an SD card); or refuse the plugin, since it leads somewhere no plugin
 * may read or can't be read. Each reason in the player's words. */
export type InputFolderVerdict =
    | { verdict: 'game'; dir: string }
    | { verdict: 'elsewhere'; reason: string }
    | { verdict: 'forbidden'; reason: string };

/* a dropped root (or an unreadable Steam library list) the folder depends on; `asked` and
 * `real` in rule form */
function droppedFor(asked: string, real: string, pc: PcGameFolders) {
    const inSteam = real.includes(`/${STEAM_GAMES_IN_LIBRARY}/`);
    return pc.dropped.find(d => {
        const folder = pc.host.ruleForm(d.folder);
        return (
            isWithin(asked, folder) ||
            isWithin(real, folder) ||
            (inSteam && d.folder.endsWith('libraryfolders.vdf'))
        );
    });
}

/* the verdict on a resolved folder in rule form: the sdk's, then by its names on this system
 * (closer names come from the sdk's list, so they're said first) */
function judgeRule(folder: string, pc: PcGameFolders): FolderVerdict {
    const judged = judgeFolder(folder, pc);
    if (judged.verdict === 'forbidden') return judged;
    const named = pc.host.namedProblem(folder);
    return named ? { verdict: 'forbidden', reason: named } : judged;
}

/* a refusal when a game folder, resolved, is a Steam install found by its files, or its logins
 * (FILES-21); a check that can't be made refuses it. Only a folder that would be read is
 * checked: one elsewhere isn't offered anyway, and checking it would list every folder above an
 * SD card's on every judgement. */
function steamVerdict(real: string, named: string, pc: PcGameFolders): InputFolderVerdict | null {
    try {
        const why = steamInstallProblem(real, pc.homePath, pc.host);
        return why ? { verdict: 'forbidden', reason: `asks to read ${named}: ${why}` } : null;
    } catch (e) {
        /* Recovered: a failed Steam check forbids the folder with the reason, since it cannot be
         * shown to be safe */
        debug('%s: %s', real, message(e));
        return {
            verdict: 'forbidden',
            reason: `asks to read ${named}, which ${unreadableText(e, pc.homePath)}`,
        };
    }
}

/* the verdict on one folder the plugin asks for, as the system writes it */
function judgeAsked(asked: string, pc: PcGameFolders): InputFolderVerdict {
    const { homePath, host } = pc;
    const named = shown(asked, homePath);
    let real: string;
    try {
        real = host.realFolder(asked);
    } catch (e) {
        /* Recovered: a folder that cannot be resolved is forbidden with the reason, since it
         * cannot be shown to be safe */
        debug('%s: %s', asked, message(e));
        return {
            verdict: 'forbidden',
            reason: `asks to read ${named}, which ${unreadableText(e, homePath)}`,
        };
    }
    const [ruleAsked, ruleReal] = [host.ruleForm(asked), host.ruleForm(real)];
    const judged = judgeRule(ruleReal, pc);
    const via = ruleReal === ruleAsked ? '' : `, a link to ${shown(real, homePath)}`;
    if (judged.verdict === 'game')
        return steamVerdict(real, `${named}${via}`, pc) ?? { verdict: 'game', dir: real };
    const dropped =
        judged.verdict === 'elsewhere' ? droppedFor(ruleAsked, ruleReal, pc) : undefined;
    if (dropped)
        return {
            verdict: 'forbidden',
            reason: `asks to read ${named}${via}, which needs ${shown(dropped.folder, homePath)}: ${dropped.reason}`,
        };
    return { verdict: judged.verdict, reason: `asks to read ${named}${via}: ${judged.reason}` };
}

/** Whether a real folder inside a game folder, reached by a `*` folder part, is itself offered
 * as a game folder (FILES-24): judged as a named subfolder is, on its own. */
export function subfolderIsGame(dir: string, pc: PcGameFolders): boolean {
    const judged = judgeAsked(dir, pc);
    /* it must lead nowhere but where it was listed (the picked folder is already real): one
     * swapped for a link since is not the folder that was listed */
    return judged.verdict === 'game' && judged.dir === dir;
}

/** The verdict on a manifest folder (`~/...`) and the subfolders it names in it: the worst of
 * them. */
export function judgeInputFolder(
    folder: string,
    subfolders: readonly string[],
    pc: PcGameFolders,
): InputFolderVerdict {
    const dir = expandHome(folder, pc.homePath);
    const unplain = [folder, ...subfolders].find(f => pc.host.manifestProblem(f) !== null);
    if (unplain !== undefined)
        return {
            verdict: 'forbidden',
            reason: `asks to read ${unplain}: ${pc.host.manifestProblem(unplain) ?? ''}`,
        };
    const verdicts = [dir, ...subfolders.map(s => pc.host.join(dir, s))].map(a =>
        judgeAsked(a, pc),
    );
    return (
        verdicts.find(v => v.verdict === 'forbidden') ??
        verdicts.find(v => v.verdict === 'elsewhere') ??
        verdicts[0] ?? { verdict: 'game', dir }
    );
}

/** Why a plugin may not load for the folders its manifest asks to read, or null: only a folder
 * leading somewhere no plugin may read refuses it; one elsewhere is just not offered. */
export function pluginFolderProblem(manifest: PluginManifest, pc: PcGameFolders): string | null {
    for (const input of manifest.games.flatMap(g => g.inputs)) {
        for (const folder of input.folders) {
            const judged = judgeInputFolder(folder, patternSubfolders(declaredFiles(input)), pc);
            if (judged.verdict === 'forbidden') return judged.reason;
        }
    }
    return null;
}
