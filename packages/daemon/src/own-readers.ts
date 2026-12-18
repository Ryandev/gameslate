import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PinnedSource } from './build-pins.js';
import { DIRECT_POLL_MS } from './direct-attach.js';
import type { ImageHashes } from './image-hashes.js';
import { NetcmdAttach, netcmdSettings, runNetcmdAttach } from './netcmd-attach.js';
import type { ProblemLog } from './problem-log.js';
import { ProcessAttach, runProcessAttach, windowsEmulators } from './process-attach.js';
import type { GameSlateDaemon } from './server.js';

/*
 * The readers the daemon runs itself when the player names a disc (GAMESLATE_NETCMD_DISC): on
 * Windows the emulator's memory, read directly (docs/specs/windows-memory.md), and RetroArch's
 * network commands, which stand down while the first streams (WINMEM-08).
 */

/** A reader the daemon runs itself, and how it's told the cog's sources and stopped. */
export interface OwnReader {
    setPlugins(sources: readonly PinnedSource[]): void;
    stop(): void;
}

interface ReaderDeps {
    hashes: ImageHashes;
    problems: ProblemLog;
    log: (line: string) => void;
}

/** A file beside the bundle (gameslate.mjs) in the Windows zip: koffi's native file (WINMEM-09),
 * the tray's icon (TRAY-10). */
export const besideBundle = (name: string) =>
    path.join(path.dirname(fileURLToPath(import.meta.url)), name);

function newProcessAttach(
    daemon: GameSlateDaemon,
    disc: string,
    deps: ReaderDeps,
): OwnReader & { attach: ProcessAttach } {
    const attach = new ProcessAttach(daemon, [], {
        disc,
        hashes: deps.hashes,
        emulators: windowsEmulators(besideBundle('koffi.node')),
        log: deps.log,
        onProblem: record => deps.problems.add(record),
    });
    daemon.onWrapperMessage(() => attach.wrapperConnected());
    const stop = runProcessAttach(attach, DIRECT_POLL_MS);
    deps.log(`  Reading ${path.basename(disc)} in a running emulator's memory`);
    return { attach, setPlugins: sources => attach.setPlugins(sources), stop };
}

/** The readers for the named disc, started; none when no disc is named. */
export function startOwnReaders(daemon: GameSlateDaemon, deps: ReaderDeps): OwnReader[] {
    const settings = netcmdSettings(process.env);
    if (!settings) return [];
    const memory =
        process.platform === 'win32' ? newProcessAttach(daemon, settings.disc, deps) : null;
    const netcmd = new NetcmdAttach(daemon, [], {
        settings,
        hashes: deps.hashes,
        log: deps.log,
        onProblem: record => deps.problems.add(record),
        ...(memory ? { readerAhead: () => memory.attach.streaming } : {}),
    });
    daemon.onWrapperMessage(() => netcmd.wrapperConnected());
    const stopNetcmd = runNetcmdAttach(netcmd);
    deps.log(
        `  Reading ${path.basename(settings.disc)} through RetroArch's network commands (UDP ${settings.port})`,
    );
    const viaNetcmd: OwnReader = {
        setPlugins: sources => netcmd.setPlugins(sources),
        stop: stopNetcmd,
    };
    return memory ? [memory, viaNetcmd] : [viaNetcmd];
}
