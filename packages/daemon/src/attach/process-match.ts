import path from 'node:path';
import {
    plainPluginText,
    type ProgramSystem,
    type ReaderReason,
    type SourceFacts,
} from '@mabelguide/sdk';
import {
    currentOs,
    PLATFORMS,
    processesOf,
    type ConsoleImage,
    type Platform,
} from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { FoundVersion } from '../unsupported-version.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { readFailureOf, type PathRefused } from './path-refused.js';
import { gameCodeBeside, type GameCode } from './game-code.js';
import {
    isUnreadableProgram,
    mayMapWindowsImages,
    platformsRunning,
} from './unreadable-programs.js';
import { readsProgram } from './program-readers.js';
import { isMabelItself, neverReadRefusal, ownNodePath, withoutDeleted } from './never-read.js';

/**
 * The plugin whose verified build id matches a running process: its native ELF, or a Wine/Proton
 * PE image mapped into it. A process named like a supported game but with an unknown build gets
 * `unsupportedDetail` instead (offsets are never guessed for an unverified build).
 */
/** What the page says when a plugin's own reason is empty once cleaned (SHELL-43). */
export const UNSUPPORTED_EXECUTABLE_SENTENCE = "Mabel can't read this version of the game.";

/** The reason a plugin gives for not reading this executable, if it names it, as plain text of at
 * most 300 characters (SHELL-43): the plugin's words are hostile, so the core cleans them here,
 * once, before any screen or log holds them. */
export function knownUnsupported(
    plugins: readonly (SourceFacts & { pluginId: string })[],
    exeName: string,
): string | undefined {
    const lower = exeName.toLowerCase();
    for (const plugin of plugins) {
        const hit = plugin.unsupportedExecutables?.find(u => u.executable.toLowerCase() === lower);
        if (!hit) continue;
        /* a plugin can't call another's game unsupported (GAMECODE-06): a program another loaded
         * plugin reads (names it, with builds to match) is that plugin's to read. Asked only of
         * a hit. */
        const another = plugins.some(
            q => q.pluginId !== plugin.pluginId && readsProgram(q, exeName),
        );
        if (!another) return plainPluginText(hit.reason) ?? UNSUPPORTED_EXECUTABLE_SENTENCE;
    }
    return undefined;
}

export interface PluginMatch<I extends ConsoleImage = ConsoleImage> {
    plugin?: PinnedSource;
    /** the build id of the program it matched (a console game's is its image's) */
    buildId?: string;
    peExePath?: string;
    /** the console game an emulator is running, with the platform that read it (the plugin
     * reads the console's memory) */
    console?: I;
    unsupportedDetail?: string;
    /** a game a plugin knows, found in a version none has verified: the game's plugin and the
     * build id read, for the plain-words screen (SHELL-32 to 39); the detail stays the log's */
    unsupportedVersion?: FoundVersion;
    /** why it isn't read, beside the detail: the code a problem record takes, never the text
     * (`checking` while an image is hashed is passing, and records nothing) */
    unsupportedReason?: UnsupportedReason;
    /** the platform that recognised the game, when one did */
    platformId?: string;
    /** this process is on the never-readable list (SETTINGS-104) and a plugin names its program:
     * nothing was matched, the caller opens nothing and walks on to its children, and the notice
     * says the program is never read (SETTINGS-105). The name is raw: a notice cleans it. A
     * refused program no plugin names is just not matched. */
    refusedProgram?: string;
    /** the process is never-readable (SETTINGS-104), named by a plugin or not: no other way of
     * matching it was tried, and the caller opens nothing in it, not even to look for a console */
    refused?: true;
}

/** why a game found can't be read: a reader reason (REPORTS-19), or still `checking` its image */
export type UnsupportedReason =
    | Extract<
          ReaderReason,
          'unreadable-file' | 'unverified-build' | 'image-refused' | 'memory-not-found'
      >
    | 'checking';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** An emulator's arguments (paths resolved against its working directory), and its process when
 * it's running: a platform may read its settings (RPCS3's installed updates). */
export interface EmulatorProcess {
    args: readonly string[];
    pid?: number;
}

type Identified<I> = { kind: 'image'; image: I } | { kind: 'unreadable'; detail: string } | null;

/* The game `platform` finds on the command line, or what the player is told when its file is
 * there but can't be read: matchPluginForPid's catch would hide that as "not a game". */
function identify<I extends ConsoleImage>(
    platform: Platform<I>,
    { args, pid }: EmulatorProcess,
): Identified<I> {
    try {
        const image = platform.identify(args, pid);
        return image ? { kind: 'image', image } : null;
    } catch (e) {
        /* Recovered: a game that cannot be identified is returned as 'unreadable' with the
         * detail, so it is said, not skipped */
        return { kind: 'unreadable', detail: messageOf(e) };
    }
}

/* `platform`'s game on the command line and the plugin that verified its build; an unverified
 * revision of a game a plugin knows is reported, any other game stays quiet. */
function matchOn<I extends ConsoleImage>(
    platform: Platform<I>,
    emulator: EmulatorProcess,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
): PluginMatch<I> | null {
    const found = identify(platform, emulator);
    if (!found) return null;
    const platformId = platform.id;
    if (found.kind === 'unreadable')
        return {
            unsupportedDetail: found.detail,
            unsupportedReason: 'unreadable-file',
            platformId,
        };
    const { image } = found;
    const candidates = plugins.filter(p => p.supportedBuildIds.has(image.buildId));
    if (candidates.length === 0) {
        const detail = image.unverifiedRevision(
            plugins.flatMap(p => [...p.supportedBuildIds.keys()]),
        );
        if (detail === null) return null;
        const known = plugins.find(p => knowsGameOf(p, image.buildId));
        return {
            unsupportedDetail: detail,
            unsupportedReason: 'unverified-build',
            platformId,
            ...(known
                ? { unsupportedVersion: { gameId: known.gameId, buildId: image.buildId } }
                : {}),
        };
    }
    const picked = pinnedPlugin(candidates, image, hashes);
    if ('unsupportedDetail' in picked) return { ...picked, platformId };
    const { plugin } = picked;
    const anchor = plugin.supportedBuildIds.get(image.buildId)?.ramAnchor;
    if (!anchor) return { plugin, console: image };
    /* said to the player, not swallowed with the /proc errors below: the game would never attach */
    try {
        return { plugin, console: image.withRamAnchor(anchor) };
    } catch (e) {
        /* Recovered: a RAM anchor that is not found is returned as an unsupported-game result
         * with the reason */
        return {
            unsupportedDetail: `${plugin.gameId}: ${messageOf(e)}`,
            unsupportedReason: 'memory-not-found',
            platformId,
        };
    }
}

/* whether `plugin` verifies another build of the game `buildId` names: the part before its first
 * dot is the game's header id (a serial, a title id, a disc's game id) */
function knowsGameOf(plugin: PinnedSource, buildId: string): boolean {
    const game = buildId.split('.')[0];
    return [...plugin.supportedBuildIds.keys()].some(id => id.startsWith(`${game}.`));
}

/* The first plugin whose pin `image` passes: two plugins may read one header id, each pinning its
 * own image, so a refusal from one doesn't stop the next. While one is still hashing, the player
 * is told it's being checked; a refusal is said only when every one refuses. */
function pinnedPlugin(
    candidates: readonly PinnedSource[],
    image: ConsoleImage,
    hashes: ImageHashes,
):
    | { plugin: PinnedSource }
    | { unsupportedDetail: string; unsupportedReason: 'checking' | 'image-refused' } {
    const refusals: string[] = [];
    let hashing: PinnedSource | null = null;
    for (const plugin of candidates) {
        const pinned = imagePinned(plugin, image, hashes);
        if (pinned === 'read') return { plugin };
        if (pinned === 'hashing') hashing ??= plugin;
        else refusals.push(`${plugin.gameId}: ${pinned.refused}`);
    }
    if (hashing)
        return {
            unsupportedDetail: `${hashing.gameId}: checking that ${path.basename(image.path)} is the image its plugin reads…`,
            unsupportedReason: 'checking',
        };
    return { unsupportedDetail: refusals.join('; '), unsupportedReason: 'image-refused' };
}

/* Whether `image` is the one its plugin's manifest pins (SETTINGS-49): `read` it, wait while its
 * sha1 is `hashing` (the next scan asks again), or why it's `refused`. */
function imagePinned(
    plugin: PinnedSource,
    image: ConsoleImage,
    hashes: ImageHashes,
): 'read' | 'hashing' | { refused: string } {
    const pin = plugin.pins.get(image.buildId);
    switch (pin?.kind) {
        case undefined:
            return { refused: `${image.buildId} isn't a build its plugin's manifest lists` };
        case 'program':
            return {
                refused: `${image.buildId} is listed as a program, not a game image an emulator runs`,
            };
        case 'image': {
            const hashed = hashes.sha1Of(image);
            if (hashed.state === 'hashing') return 'hashing';
            if (hashed.state === 'failed')
                return { refused: `${hashed.reason}, so it isn't read by its header alone` };
            return pin.sha1s.includes(hashed.sha1)
                ? 'read'
                : {
                      refused: `${path.basename(image.path)} has ${image.buildId}'s header but isn't the image its plugin reads (sha1 ${hashed.sha1}, the plugin pins ${pinnedShown(pin.sha1s)})`,
                  };
        }
    }
}

/* The plugin's list as one short line: its first, and how many more (SETTINGS-828). Each is
 * validated hex from the manifest, never longer than a sha1. */
function pinnedShown(sha1s: readonly string[]): string {
    const [first = '', ...rest] = sha1s;
    return rest.length === 0 ? first : `${first} and ${rest.length} more`;
}

/**
 * An emulator started with a console game: the plugin that verified that game's build, tried
 * against each platform in turn. A game no plugin knows is not reported: emulators run many games.
 * A platform that can't read its file, or finds an unverified revision, doesn't stop the others:
 * a later verified match wins, else the first such detail is the answer.
 */
export function matchConsole<I extends ConsoleImage>(
    emulator: EmulatorProcess,
    plugins: readonly PinnedSource[],
    platforms: readonly Platform<I>[],
    hashes: ImageHashes,
): PluginMatch<I> | null {
    let unsupported: PluginMatch<I> | null = null;
    for (const platform of platforms) {
        const match = matchOn(platform, emulator, plugins, hashes);
        if (match?.plugin) return match;
        unsupported ??= match;
    }
    return unsupported;
}

/** The build id a match was made on: the program's, or the game image's. */
export function buildIdOf(match: PluginMatch): string | null {
    return match.buildId ?? match.console?.buildId ?? null;
}

/** `plugin` for a program it verified, unless its manifest lists that build as a game image
 * (read only inside an emulator, by its sha1) or not at all (SETTINGS-48), or the program is a
 * Unity player running another game's code than the build pins (MONO-01, MONO-02). */
export function programMatch(
    plugin: PinnedSource,
    buildId: string,
    gameCode: GameCode,
): PluginMatch {
    const pin = plugin.pins.get(buildId);
    switch (pin?.kind) {
        case 'program':
            return codeMatch(plugin, buildId, { pinned: pin.gameCodeSha1, gameCode });
        case 'image':
            return {
                unsupportedDetail: `${plugin.gameId}: ${buildId} is listed as a game image, not a program`,
            };
        case undefined:
            return {
                unsupportedDetail: `${plugin.gameId}: ${buildId} isn't a build its plugin's manifest lists`,
            };
    }
}

function codeMatch(
    plugin: PinnedSource,
    buildId: string,
    { pinned, gameCode }: { pinned: readonly string[] | undefined; gameCode: GameCode },
): PluginMatch {
    const refused = (why: string): PluginMatch => ({
        unsupportedDetail: `${plugin.gameId}: ${why}`,
        unsupportedReason: 'image-refused',
    });
    if (gameCode.kind === 'unreadable')
        return refused(
            `which Unity game this is can't be told (${gameCode.reason}), so it isn't read`,
        );
    if (pinned === undefined)
        return gameCode.kind === 'none'
            ? { plugin, buildId }
            : refused(
                  "its plugin doesn't say which Unity game it reads (a Unity program can be the same in many games), so it isn't read",
              );
    switch (gameCode.kind) {
        case 'checking':
            return {
                unsupportedDetail: `${plugin.gameId}: checking that this is the Unity game its plugin reads…`,
                unsupportedReason: 'checking',
            };
        case 'none':
            return refused("there is no Unity game's code beside it, so it isn't read");
        case 'sha1':
            return pinned.includes(gameCode.sha1)
                ? { plugin, buildId }
                : refused(
                      `this Unity game, or this version of it, isn't one its plugin reads (game code sha1 ${gameCode.sha1})`,
                  );
    }
}

/* The first of the plugins that verified a program's build which may read it. Several can: one
 * Unity player runs many games. While one's game is being checked the player is told so; a refusal
 * is said only when every one refuses, and is of the game whose program has this file name, if any: a
 * patch can keep a game's player, or move it to one that only other games pin (MONO-32). Null when none knows the build. */
function programPlugin(
    { exePath, buildId, system }: { exePath: string; buildId: string; system: ProgramSystem },
    plugins: readonly PinnedSource[],
    gameCode: (exePath: string) => GameCode,
): PluginMatch | null {
    const verified = plugins.filter(p => p.supportedBuildIds.has(buildId));
    if (verified.length === 0) return null;
    const code = gameCode(exePath);
    const matches = verified.map(p => programMatch(p, buildId, code));
    const settled =
        matches.find(m => m.plugin) ?? matches.find(m => m.unsupportedReason === 'checking');
    if (settled) return settled;
    const program = path.basename(withoutDeleted(exePath));
    const named = plugins.find(p => readsProgram(p, program));
    if (named && code.kind === 'sha1')
        return {
            unsupportedDetail: `${named.gameId}: this version isn't one its plugin reads (build ${buildId}, game code sha1 ${code.sha1})`,
            unsupportedReason: 'image-refused',
            unsupportedVersion: { gameId: named.gameId, buildId, system },
        };
    const refusals = matches.flatMap(m => m.unsupportedDetail ?? []);
    return { ...matches[0], unsupportedDetail: refusals.join('; ') };
}

/** What matching a program needs beside it and the plugins. */
export interface ProgramContext {
    platforms: readonly Platform[];
    gameCode: (exePath: string) => GameCode;
}

/** The plugin that verified a native program, from its path and (read only when needed) its
 * build id. Wine's own programs and a platform's emulator are never matched (#35). */
export function matchElfProgram(
    exePath: string,
    readBuildId: () => string | null,
    plugins: readonly PinnedSource[],
    { platforms, gameCode }: ProgramContext,
): PluginMatch | null {
    const baseName = path.basename(withoutDeleted(exePath));
    /* judged by its name alone: its build id is never read */
    const refusal = neverReadRefusal([baseName], plugins);
    if (refusal) return refusal;
    /* a Wine process's own program is wine-preloader: its game is the PE mapped into it */
    if (isUnreadableProgram(baseName, platforms)) return null;
    const reason = knownUnsupported(plugins, baseName);
    if (reason) return { unsupportedDetail: reason };
    const buildId = readBuildId();
    if (!buildId) return null;
    const match = programPlugin({ exePath, buildId, system: 'Linux' }, plugins, gameCode);
    if (match) return match;
    const hinted = plugins.find(p => readsProgram(p, baseName));
    return hinted
        ? {
              unsupportedDetail: `${baseName} (buildId ${buildId} not in verified offset table)`,
              unsupportedVersion: { gameId: hinted.gameId, buildId, system: 'Linux' },
          }
        : null;
}

/** A mapped PE image, as the OS's `mappedPeExecutables` reports one. */
export interface MappedImage {
    exePath: string;
    pe: { buildId: string | null };
}

/** The plugin that verified one of a process's mapped PE images, skipping Wine's own programs
 * and a platform's emulator (#35): a plugin's `program` never reads those, whatever it pins. */
export function matchPeImages(
    images: readonly MappedImage[],
    plugins: readonly PinnedSource[],
    { platforms, gameCode }: ProgramContext,
): PluginMatch {
    let unsupportedDetail: string | undefined;
    let unsupportedVersion: FoundVersion | undefined;
    /* one never-readable PE refuses the whole process: openMemory would read all of it */
    const refusal = neverReadRefusal(
        images.map(img => img.exePath),
        plugins,
    );
    if (refusal) return refusal;
    for (const img of images) {
        if (isUnreadableProgram(img.exePath, platforms)) continue;
        const peBase = path.basename(withoutDeleted(img.exePath));
        const reason = knownUnsupported(plugins, peBase);
        if (reason) return { unsupportedDetail: reason };
        const match =
            img.pe.buildId === null
                ? null
                : programPlugin(
                      { exePath: img.exePath, buildId: img.pe.buildId, system: 'Windows' },
                      plugins,
                      gameCode,
                  );
        if (match) return match.plugin ? { ...match, peExePath: img.exePath } : match;
        for (const plugin of plugins) {
            if (readsProgram(plugin, peBase)) {
                unsupportedDetail = `${peBase} (PE buildId ${img.pe.buildId ?? 'none'} not in verified offset table)`;
                unsupportedVersion = {
                    gameId: plugin.gameId,
                    buildId: img.pe.buildId,
                    system: 'Windows',
                };
            }
        }
    }
    return unsupportedDetail && unsupportedVersion ? { unsupportedDetail, unsupportedVersion } : {};
}

/** A process's arguments with relative paths resolved against its own working directory, not
 * the daemon's (`cd ~/roms && gopher64 oot.z64`). */
export function argumentsAsPaths(pid: number): string[] {
    const processes = processesOf(currentOs());
    const cwd = processes.workingDirectory(pid);
    return processes.commandLine(pid).map(arg => path.resolve(cwd, arg));
}

/** What `matchPluginForPid` found of a process: its match (possibly nothing), or that its path
 * was refused, or that it couldn't be read for another reason (`unreadable`: skipped, never
 * called "not a game"). A process that vanished (ENOENT, ESRCH) matches nothing. */
export type PidMatch =
    { kind: 'matched'; match: PluginMatch } | PathRefused | { kind: 'unreadable' };

/** The game and launcher hint a notice names: the plugin's own and the core's platform text. */
export interface NoticeGame {
    plugin: PinnedSource;
    launcherHint?: string;
}

/**
 * The game a process whose path was refused is running, for a notice only (SETTINGS-532): it
 * never reads, attaches or says what the command line holds. Strict: the base name of `argv[0]` is
 * a known emulator's program, and one of the absolute arguments is a disc or ROM a plugin
 * supports. A later argument's name, an unpacked `sh -c`, a relative path, the working directory
 * and the environment are never looked at (a file manager called `dolphin`, an editor on
 * `retroarch.cfg` and Steam's `reaper` all say nothing).
 */
export function gameOnCommandLine(
    pid: number,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
    platforms: readonly Platform[] = PLATFORMS,
): NoticeGame | null {
    const [program, ...rest] = processesOf(currentOs()).commandLine(pid);
    if (program === undefined) return null;
    const known = platformsRunning(program, platforms);
    const absolute = rest.filter(arg => path.isAbsolute(arg));
    const match = matchConsole({ args: [program, ...absolute] }, plugins, known, hashes);
    if (!match?.plugin) return null;
    const hint = match.console?.platform.launcherHint;
    return hint === undefined
        ? { plugin: match.plugin }
        : { plugin: match.plugin, launcherHint: hint };
}

export function matchPluginForPid(
    pid: number,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
    platforms: readonly Platform[] = PLATFORMS,
): PidMatch {
    try {
        const processes = processesOf(currentOs());
        const exePath = processes.exePath(pid);
        /* Wine / Proton: PE64 `.exe` images mapped into the process (its memory mappings), read
         * only of a program that can hold one: a native program's map is the look's biggest cost */
        const images = mayMapWindowsImages(exePath, () => processes.commandLine(pid))
            ? processes.mappedPeExecutables(pid)
            : [];
        /* never read (SETTINGS-104): decided once, before any way of matching runs */
        const refusal =
            neverReadRefusal([exePath, ...images.map(img => img.exePath)], plugins) ??
            (isMabelItself(pid, exePath, processes.commandLine(pid), ownNodePath())
                ? { refused: true }
                : null);
        if (refusal) return { kind: 'matched', match: refusal };
        const argPaths = argumentsAsPaths(pid);
        const program: ProgramContext = {
            platforms,
            gameCode: programPath => gameCodeBeside(programPath, hashes),
        };
        return {
            kind: 'matched',
            match:
                matchElfProgram(
                    exePath,
                    () => processes.executableBuildId(pid),
                    plugins,
                    program,
                ) ??
                matchConsole({ args: argPaths, pid }, plugins, platforms, hashes) ??
                matchPeImages(images, plugins, program),
        };
    } catch (e) {
        /* Recovered: a process that vanished (ENOENT, ESRCH) is not a game we can attach to; one
         * the system refuses or can't read (with or without a system code, said once) is its own
         * result, skipped: one process's failure must not end a scan that runs in a timer. */
        const failure = readFailureOf(e);
        return failure.kind === 'gone' ? { kind: 'matched', match: {} } : failure;
    }
}
