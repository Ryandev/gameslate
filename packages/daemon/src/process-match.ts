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
    type RunningConsole,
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

export interface PluginMatch {
    plugin?: GamePlugin;
    peExePath?: string;
    /** the console game an emulator is running (the plugin reads the console's memory) */
    console?: RunningConsole;
    unsupportedDetail?: string;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* The game `platform` finds on the command line, or what the player is told when its file is
 * there but can't be read: matchPluginForPid's catch would hide that as "not a game". */
function identify(
    platform: Platform,
    commandLine: readonly string[],
): ConsoleImage | { unsupportedDetail: string } | null {
    try {
        return platform.identify(commandLine);
    } catch (e) {
        return { unsupportedDetail: messageOf(e) };
    }
}

/* `platform`'s game on the command line and the plugin that verified its build; an unverified
 * revision of a game a plugin knows is reported, any other game stays quiet. */
function matchOn(
    platform: Platform,
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
): PluginMatch | null {
    const image = identify(platform, commandLine);
    if (!image || 'unsupportedDetail' in image) return image;
    const plugin = plugins.find(p => p.supportedBuildIds.has(image.buildId));
    if (!plugin) {
        const detail = image.unverifiedRevision(
            plugins.flatMap(p => [...p.supportedBuildIds.keys()]),
        );
        return detail === null ? null : { unsupportedDetail: detail };
    }
    const anchor = plugin.supportedBuildIds.get(image.buildId)?.ramAnchor;
    if (!anchor) return { plugin, console: { platform, image } };
    /* said to the player, not swallowed with the /proc errors below: the game would never attach */
    try {
        return { plugin, console: { platform, image: image.withRamAnchor(anchor) } };
    } catch (e) {
        return { unsupportedDetail: `${plugin.gameId}: ${messageOf(e)}` };
    }
}

/**
 * An emulator started with a console game: the plugin that verified that game's build, tried
 * against each platform in turn. A game no plugin knows is not reported: emulators run many games.
 */
export function matchConsole(
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
    platforms: readonly Platform[] = PLATFORMS,
): PluginMatch | null {
    for (const platform of platforms) {
        const match = matchOn(platform, commandLine, plugins);
        if (match) return match;
    }
    return null;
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
            matchConsole(argPaths, plugins) ??
            matchMappedPe(pid, plugins)
        );
    } catch {
        /* /proc/<pid> vanished or isn't ours to read: not a game we can attach to. */
        return {};
    }
}
