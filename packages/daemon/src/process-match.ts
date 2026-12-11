import fs from 'node:fs';
import path from 'node:path';
import {
    findMappedPeExecutables,
    parseElfFile,
    parseProcMaps,
    PLATFORMS,
    readCommandLine,
    type ConsoleImage,
    type GamePlugin,
    type Platform,
} from '@gameslate/sources';

/**
 * The plugin whose verified build id matches a running process: its native ELF, or a Wine/Proton
 * PE image mapped into it. A process named like a supported game but with an unknown build gets
 * `unsupportedDetail` instead (offsets are never guessed for an unverified build).
 */
/** The reason a plugin gives for not reading this executable, if it names it. */
export function knownUnsupported(
    plugins: readonly GamePlugin[],
    exeName: string,
): string | undefined {
    const lower = exeName.toLowerCase();
    for (const plugin of plugins) {
        const hit = plugin.unsupportedExecutables?.find(u => u.executable.toLowerCase() === lower);
        if (hit) return hit.reason;
    }
    return undefined;
}

export interface PluginMatch<I extends ConsoleImage = ConsoleImage> {
    plugin?: GamePlugin;
    peExePath?: string;
    /** the console game an emulator is running, with the platform that read it (the plugin
     * reads the console's memory) */
    console?: I;
    unsupportedDetail?: string;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Identified<I> = { kind: 'image'; image: I } | { kind: 'unreadable'; detail: string } | null;

/* The game `platform` finds on the command line, or what the player is told when its file is
 * there but can't be read: matchPluginForPid's catch would hide that as "not a game". */
function identify<I extends ConsoleImage>(
    platform: Platform<I>,
    commandLine: readonly string[],
): Identified<I> {
    try {
        const image = platform.identify(commandLine);
        return image ? { kind: 'image', image } : null;
    } catch (e) {
        return { kind: 'unreadable', detail: messageOf(e) };
    }
}

/* `platform`'s game on the command line and the plugin that verified its build; an unverified
 * revision of a game a plugin knows is reported, any other game stays quiet. */
function matchOn<I extends ConsoleImage>(
    platform: Platform<I>,
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
): PluginMatch<I> | null {
    const found = identify(platform, commandLine);
    if (!found) return null;
    if (found.kind === 'unreadable') return { unsupportedDetail: found.detail };
    const { image } = found;
    const plugin = plugins.find(p => p.supportedBuildIds.has(image.buildId));
    if (!plugin) {
        const detail = image.unverifiedRevision(
            plugins.flatMap(p => [...p.supportedBuildIds.keys()]),
        );
        return detail === null ? null : { unsupportedDetail: detail };
    }
    const anchor = plugin.supportedBuildIds.get(image.buildId)?.ramAnchor;
    if (!anchor) return { plugin, console: image };
    /* said to the player, not swallowed with the /proc errors below: the game would never attach */
    try {
        return { plugin, console: image.withRamAnchor(anchor) };
    } catch (e) {
        return { unsupportedDetail: `${plugin.gameId}: ${messageOf(e)}` };
    }
}

/**
 * An emulator started with a console game: the plugin that verified that game's build, tried
 * against each platform in turn. A game no plugin knows is not reported: emulators run many games.
 * A platform that can't read its file, or finds an unverified revision, doesn't stop the others:
 * a later verified match wins, else the first such detail is the answer.
 */
export function matchConsole<I extends ConsoleImage>(
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
    platforms: readonly Platform<I>[],
): PluginMatch<I> | null {
    let unsupported: PluginMatch<I> | null = null;
    for (const platform of platforms) {
        const match = matchOn(platform, commandLine, plugins);
        if (match?.plugin) return match;
        unsupported ??= match;
    }
    return unsupported;
}

/* The process's own (native ELF) executable: a verified build, or a known game's unknown build. */
function matchNative(pid: number, plugins: readonly GamePlugin[]): PluginMatch | null {
    const procExe = `/proc/${pid}/exe`;
    const baseName = path.basename(fs.readlinkSync(procExe));
    const reason = knownUnsupported(plugins, baseName);
    if (reason) return { unsupportedDetail: reason };
    const elf = parseElfFile(procExe);
    if (!elf?.buildId) return null;
    for (const plugin of plugins) {
        if (plugin.supportedBuildIds.has(elf.buildId)) return { plugin };
        if (plugin.executableHints.includes(baseName)) {
            return {
                unsupportedDetail: `${baseName} (buildId ${elf.buildId} not in verified offset table)`,
            };
        }
    }
    return null;
}

/* Wine / Proton: PE64 `.exe` images mapped into the process (`/proc/<pid>/maps`). */
function matchMappedPe(pid: number, plugins: readonly GamePlugin[]): PluginMatch {
    const mapsText = fs.readFileSync(`/proc/${pid}/maps`, 'utf8');
    let unsupportedDetail: string | undefined;
    for (const img of findMappedPeExecutables(parseProcMaps(mapsText))) {
        const peBase = path.basename(img.exePath);
        const reason = knownUnsupported(plugins, peBase);
        if (reason) return { unsupportedDetail: reason };
        for (const plugin of plugins) {
            if (img.pe.buildId && plugin.supportedBuildIds.has(img.pe.buildId)) {
                return { plugin, peExePath: img.exePath };
            }
            if (plugin.executableHints.some(h => h.toLowerCase() === peBase.toLowerCase())) {
                unsupportedDetail = `${peBase} (PE buildId ${img.pe.buildId ?? 'none'} not in verified offset table)`;
            }
        }
    }
    return unsupportedDetail ? { unsupportedDetail } : {};
}

/* A process's arguments with relative paths resolved against its own working directory, not
 * the daemon's (`cd ~/roms && gopher64 oot.z64`). */
function argumentsAsPaths(pid: number): string[] {
    const cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
    return readCommandLine(pid).map(arg => path.resolve(cwd, arg));
}

export function matchPluginForPid(pid: number, plugins: readonly GamePlugin[]): PluginMatch {
    try {
        const argPaths = argumentsAsPaths(pid);
        return (
            matchNative(pid, plugins) ??
            matchConsole(argPaths, plugins, PLATFORMS) ??
            matchMappedPe(pid, plugins)
        );
    } catch {
        /* /proc/<pid> vanished or isn't ours to read: not a game we can attach to. */
        return {};
    }
}
