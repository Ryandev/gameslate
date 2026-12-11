import fs from 'node:fs';
import path from 'node:path';
import {
    discFileFromCommandLine,
    findMappedPeExecutables,
    n64BuildId,
    parseElfFile,
    parseProcMaps,
    psxBuildId,
    readCommandLine,
    romFileFromCommandLine,
    withPsxRamAnchor,
    withRamAnchor,
    type DiscFs,
    type GamePlugin,
    type N64Rom,
    type PsxDisc,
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
    /** the N64 game an emulator is running (the plugin reads the console's memory) */
    n64Rom?: N64Rom;
    /** the PlayStation game an emulator is running (the plugin reads the console's 2 MB RAM) */
    psxDisc?: PsxDisc;
    unsupportedDetail?: string;
}

/**
 * An emulator started with an N64 ROM: the plugin that verified that game's build (its header's
 * code and version). A ROM no plugin knows is not reported: emulators run many games.
 */
export function matchN64Rom(
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
    readHead?: (path: string) => Uint8Array | null,
    readBytes?: (path: string, offset: number, length: number) => Uint8Array | null,
): PluginMatch | null {
    const file = romFileFromCommandLine(commandLine, readHead);
    if (!file) return null;
    const { rom } = file;
    const plugin = plugins.find(p => p.supportedBuildIds.has(n64BuildId(rom)));
    if (!plugin) return null;
    const anchor = plugin.supportedBuildIds.get(n64BuildId(rom))?.ramAnchor;
    if (!anchor) return { plugin, n64Rom: rom };
    /* said to the player, not swallowed with the /proc errors below: the game would never attach */
    try {
        return { plugin, n64Rom: withRamAnchor(rom, file.path, anchor, readBytes) };
    } catch (e) {
        return {
            unsupportedDetail: `${plugin.gameId}: ${e instanceof Error ? e.message : String(e)}`,
        };
    }
}

/**
 * An emulator started with a PlayStation disc: the plugin that verified that disc's build
 * (`<SERIAL>.<exe-crc32>`). A disc whose serial a plugin knows with a different executable CRC is
 * reported as an unverified revision; any other PSX disc stays quiet.
 */
export function matchPsxDisc(
    commandLine: readonly string[],
    plugins: readonly GamePlugin[],
    discFs?: DiscFs,
    readBytes?: (path: string, offset: number, length: number) => Uint8Array | null,
): PluginMatch | null {
    let file: ReturnType<typeof discFileFromCommandLine>;
    try {
        file = discFileFromCommandLine(commandLine, discFs);
    } catch (e) {
        /* a disc that's there but can't be read (EACCES, EIO, a parser fault) is said to the
         * player; matchPluginForPid's catch would hide it as "not a game" */
        return {
            unsupportedDetail: `a PlayStation disc on the command line couldn't be read: ${e instanceof Error ? e.message : String(e)}`,
        };
    }
    if (!file) return null;
    const { disc } = file;
    const buildId = psxBuildId(disc);
    const plugin = plugins.find(p => p.supportedBuildIds.has(buildId));
    if (!plugin) {
        const serialPrefix = `${disc.serial}.`;
        const sameSerial = plugins.find(p =>
            [...p.supportedBuildIds.keys()].some(id => id.startsWith(serialPrefix)),
        );
        return sameSerial
            ? {
                  unsupportedDetail: `${disc.serial} (buildId ${buildId} not in verified offset table)`,
              }
            : null;
    }
    const anchor = plugin.supportedBuildIds.get(buildId)?.ramAnchor;
    if (!anchor) return { plugin, psxDisc: disc };
    try {
        return { plugin, psxDisc: withPsxRamAnchor(disc, file.path, anchor, readBytes) };
    } catch (e) {
        return {
            unsupportedDetail: `${plugin.gameId}: ${e instanceof Error ? e.message : String(e)}`,
        };
    }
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
            matchN64Rom(argPaths, plugins) ??
            matchPsxDisc(argPaths, plugins) ??
            matchMappedPe(pid, plugins)
        );
    } catch {
        /* /proc/<pid> vanished or isn't ours to read: not a game we can attach to. */
        return {};
    }
}
