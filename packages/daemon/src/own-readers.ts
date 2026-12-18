import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PinnedSource } from './build-pins.js';
import { DIRECT_POLL_MS } from './direct-attach.js';
import type { ImageHashes } from './image-hashes.js';
import {
    NetcmdAttach,
    namedDisc,
    netcmdSettings,
    runNetcmdAttach,
    type NetcmdSettings,
} from './netcmd-attach.js';
import type { ProblemLog } from './problem-log.js';
import { ProcessAttach, runProcessAttach, windowsEmulators } from './process-attach.js';
import type { GameSlateDaemon } from './server.js';

/*
 * The reader the daemon runs itself when the player names a disc (GAMESLATE_NETCMD_DISC): on
 * Windows only the emulator's memory, read directly (docs/specs/windows-memory.md, WINMEM-12);
 * elsewhere RetroArch's network commands (docs/specs/netcmd.md: macOS's planned route, and on
 * Linux a developer's, as only the Windows setup names a disc).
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

function newProcessAttach(daemon: GameSlateDaemon, disc: string, deps: ReaderDeps): OwnReader {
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
    return { setPlugins: sources => attach.setPlugins(sources), stop };
}

/** How the daemon reads the named disc's game on a system (WINMEM-12). */
export function ownReaderFor(platform: NodeJS.Platform): 'process-memory' | 'network-commands' {
    return platform === 'win32' ? 'process-memory' : 'network-commands';
}

function newNetcmdAttach(
    daemon: GameSlateDaemon,
    settings: NetcmdSettings,
    deps: ReaderDeps,
): OwnReader {
    const netcmd = new NetcmdAttach(daemon, [], {
        settings,
        hashes: deps.hashes,
        log: deps.log,
        onProblem: record => deps.problems.add(record),
    });
    daemon.onWrapperMessage(() => netcmd.wrapperConnected());
    const stop = runNetcmdAttach(netcmd);
    deps.log(
        `  Reading ${path.basename(settings.disc)} through RetroArch's network commands (UDP ${settings.port})`,
    );
    return { setPlugins: sources => netcmd.setPlugins(sources), stop };
}

/** The reader for the named disc on this system, started; none when no disc is named. */
export function startOwnReaders(
    daemon: GameSlateDaemon,
    deps: ReaderDeps,
    platform: NodeJS.Platform,
): OwnReader[] {
    switch (ownReaderFor(platform)) {
        case 'process-memory': {
            /* no port here: GAMESLATE_NETCMD_PORT means nothing on Windows (WINMEM-12) */
            const disc = namedDisc(process.env);
            return disc ? [newProcessAttach(daemon, disc, deps)] : [];
        }
        case 'network-commands': {
            const settings = netcmdSettings(process.env);
            return settings ? [newNetcmdAttach(daemon, settings, deps)] : [];
        }
    }
}
