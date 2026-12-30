import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discMessage, type DiscStatus, type PluginManifest } from '@gameslate/sdk';
import { monotonicMs, PLATFORMS, type Os } from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { DIRECT_POLL_MS } from './direct-attach.js';
import { DiscSearch, discStatusOf } from '../game-folders/disc-search.js';
import type { FolderSwitchesNow } from '../game-folders/switched-off.js';
import { gameFolderRoots, type PcGameFolders } from '../game-folders/game-folders.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import {
    DISC_SETTING,
    NetcmdAttach,
    namedDisc,
    netcmdSettings,
    OLD_DISC_SETTING,
    runNetcmdAttach,
    type NetcmdSettings,
} from './netcmd-attach.js';
import type { ProblemLog } from '../problems/problem-log.js';
import type { SourceGate } from './source-gate.js';
import { osPrograms } from './program-access.js';
import { ProgramAttach } from './program-attach.js';
import { osEmulators } from './emulator-access.js';
import { ProcessAttach, runProcessAttach, type DiscAnswer } from './process-attach.js';
import type { WindowsProgram } from './windows-programs.js';
import type { GameSlateDaemon } from '../server.js';

/*
 * The reader the daemon runs itself: on Windows the emulator's memory, read directly
 * (docs/specs/windows-memory.md, WINMEM-12), for the disc the player named (GAMESLATE_DISC) or
 * the one found by itself in the plugins' game folders (docs/specs/windows-installer.md,
 * DISC-01..04); elsewhere, only when a disc is named, RetroArch's network commands
 * (docs/specs/netcmd.md: macOS's planned route, and on Linux a developer's).
 */

/** How often the game folders are searched for a disc (DISC-01). */
export const DISC_SEARCH_MS = 10_000;

/** A reader the daemon runs itself, and how it's told the cog's sources and stopped. */
export interface OwnReader {
    /** `blocked`: the games the player blocked, whose disc is known and memory never opened */
    setPlugins(sources: readonly PinnedSource[], blocked?: readonly PinnedSource[]): void;
    stop(): void;
}

export interface ReaderDeps {
    hashes: ImageHashes;
    problems: ProblemLog;
    log: (line: string) => void;
    /** the loaded plugins' games, whose folders are searched for a disc */
    games: () => ReadonlyArray<PluginManifest['games'][number]>;
    /** this PC's game folders, as the folder rule judges them */
    pc: () => PcGameFolders;
    /** the folders the player switched off, where the search doesn't look (DISC-23) */
    switches: (pc: PcGameFolders) => FolderSwitchesNow | { problem: string };
    /** why a file every reader depends on can't be used, or null (SETTINGS-367) */
    problem: () => string | null;
    now?: () => number;
    /** the PC games to read (the developer build's own list); absent, the core's */
    programs?: readonly WindowsProgram[];
}

/** What the daemon's own readers use: the loaded plugins' games and this PC's game folders for
 * the disc search (DISC-01). */
export function ownReaderDeps({
    control,
    ...rest
}: Pick<ReaderDeps, 'hashes' | 'problems' | 'log' | 'programs'> & {
    control: () => {
        manifests(): ReadonlyArray<{ manifest: PluginManifest }>;
        gate(): Pick<SourceGate, 'problem'>;
        folderSwitches: ReaderDeps['switches'];
    };
}): ReaderDeps {
    /* the disc search judges the folders every DISC_SEARCH_MS: a folder left out is said when
     * it first is, and again only after it was let in for a while */
    let said = new Set<string>();
    const judged = () => {
        const lines = new Set<string>();
        const pc = gameFolderRoots(os.homedir(), line => lines.add(line));
        for (const line of lines) if (!said.has(line)) console.error(line);
        said = lines;
        return pc;
    };
    return {
        ...rest,
        games: () =>
            control()
                .manifests()
                .flatMap(p => p.manifest.games),
        pc: judged,
        problem: () => control().gate().problem(),
        switches: pc => control().folderSwitches(pc),
    };
}

/** The disc the Windows reader reads, and its status for the screens (null while it can't say
 * yet: no plugins loaded). */
export interface DiscSource {
    disc(): DiscAnswer;
    status(): DiscStatus | null;
    /** `blocked`: the blocked games' sources, whose disc counts only when there is no other */
    setPlugins(sources: readonly PinnedSource[], blocked?: readonly PinnedSource[]): void;
}

/** The disc the player named: read as named, nothing searched (DISC-04); a name that leads
 * nowhere is said, not read. */
export function namedDiscSource(named: NonNullable<ReturnType<typeof namedDisc>>): DiscSource {
    const status = () => ({
        kind: 'named' as const,
        file: path.basename(named.path),
        setting: named.setting,
        there: fs.existsSync(named.path),
    });
    return {
        disc: () => {
            const now = status();
            return now.there ? { path: named.path } : { notice: discMessage(now) };
        },
        status,
        setPlugins: () => {},
    };
}

/* No disc and nothing found that the player has: the notice that waits for an emulator (DISC-20).
 * A disc found but unusable, or several, is said at once (DISC-21). */
function noDiscYet(status: DiscStatus): boolean {
    switch (status.kind) {
        case 'none':
            return status.unreadable.length === 0 && status.otherVersions.length === 0;
        case 'cant-tell':
            return true;
        case 'found':
        case 'named':
        case 'several':
            return false;
    }
}

/* what the disc search's reader says until the plugins have loaded */
const LOADING = 'GameSlate is loading its plugins.';

/** The disc found by itself, searched for at most every DISC_SEARCH_MS (DISC-01..03), once the
 * plugins are loaded. The reader is handed the data track the search checked, never the cue to
 * read again (DISC-06). */
export function searchedDiscSource(deps: ReaderDeps, search: Pick<DiscSearch, 'look'>): DiscSource {
    const now = deps.now ?? monotonicMs;
    let plugins: readonly PinnedSource[] | null = null;
    let blockedGames: readonly PinnedSource[] = [];
    let last: { at: number; status: DiscStatus; file: string | null; track: string | null } | null =
        null;
    const current = (loaded: readonly PinnedSource[]) => {
        if (last && now() - last.at < DISC_SEARCH_MS) return last;
        const pc = deps.pc();
        const look = search.look(deps.games(), loaded, pc, blockedGames);
        const found = look.kind === 'found' ? look.disc : null;
        const status = discStatusOf(look, pc);
        /* the full path in the log only (DISC-05); said again only when it changes */
        const file = found?.file ?? null;
        if (last === null || file !== last.file || discMessage(status) !== discMessage(last.status))
            deps.log(`  Game disc: ${file ?? discMessage(status)}`);
        last = { at: now(), status, file, track: found?.track ?? null };
        return last;
    };
    return {
        disc: () => {
            if (plugins === null) return { notice: LOADING };
            const { track, status } = current(plugins);
            if (track !== null) return { path: track };
            const notice = discMessage(status);
            return noDiscYet(status) ? { notice, whenEmulatorRuns: true } : { notice };
        },
        status: () => (plugins === null ? null : current(plugins).status),
        setPlugins: (sources, blocked = []) => {
            plugins = sources;
            blockedGames = blocked;
            last = null;
        },
    };
}

/** A file beside the bundle (gameslate.mjs) in the Windows zip: koffi's native file (WINMEM-09),
 * the tray's icon (TRAY-10). */
export const besideBundle = (name: string) =>
    path.join(path.dirname(fileURLToPath(import.meta.url)), name);

function newProcessAttach(
    daemon: GameSlateDaemon,
    discs: DiscSource,
    deps: ReaderDeps,
    os: Os,
): OwnReader {
    const attach = new ProcessAttach(daemon, daemon.consent, [], {
        disc: () => discs.disc(),
        hashes: deps.hashes,
        problem: deps.problem,
        emulators: osEmulators(os),
        log: deps.log,
        onProblem: record => deps.problems.add(record),
    });
    daemon.onWrapperMessage(() => attach.wrapperConnected());
    daemon.onUnread(gameId => attach.unread(gameId));
    daemon.onAnswersChanged(() => attach.answersChanged());
    daemon.setDiscStatus(() => discs.status());
    const stop = runProcessAttach(attach, DIRECT_POLL_MS);
    deps.log("  Reading the game disc's game in running emulators' memory, once it is allowed");
    return {
        setPlugins: (sources, blocked = []) => {
            /* a blocked game's disc is still found, so it isn't said to be missing */
            discs.setPlugins(sources, blocked);
            attach.setPlugins(sources, blocked);
        },
        stop,
    };
}

/* A listed PC game's memory, read only after the player's yes for that run (docs/specs/windows-games.md):
 * none on a system that has no such reader. */
function newProgramAttach(daemon: GameSlateDaemon, deps: ReaderDeps, os: Os): OwnReader[] {
    const access = osPrograms(os, () => ({ pc: deps.pc(), ownNode: process.execPath }));
    if (access === null) return [];
    const attach = new ProgramAttach(daemon, daemon.consent, [], {
        access,
        programs: deps.programs,
        ownPid: process.pid,
        log: deps.log,
    });
    daemon.onUnread(gameId => attach.unread(gameId));
    const stop = runProcessAttach(attach, DIRECT_POLL_MS, undefined, {
        said: "a PC game's memory",
        label: 'PC game memory read',
    });
    deps.log("  Reading a listed PC game's memory, once it is allowed");
    return [{ setPlugins: sources => attach.setPlugins(sources), stop }];
}

/** How the daemon reads the named disc's game on a system (WINMEM-12). */
export function ownReaderFor(os: Os): 'process-memory' | 'network-commands' {
    return os.ownReader;
}

function newNetcmdAttach(
    daemon: GameSlateDaemon,
    settings: NetcmdSettings,
    deps: ReaderDeps,
): OwnReader {
    const netcmd = new NetcmdAttach(daemon, daemon.consent, [], {
        settings,
        hashes: deps.hashes,
        problem: deps.problem,
        log: deps.log,
        onProblem: record => deps.problems.add(record),
    });
    daemon.onWrapperMessage(() => netcmd.wrapperConnected());
    daemon.onUnread(gameId => netcmd.unread(gameId));
    const stop = runNetcmdAttach(netcmd);
    deps.log(
        `  Reading ${path.basename(settings.disc)} through RetroArch's network commands (UDP ${settings.port}), once it is allowed`,
    );
    return { setPlugins: (sources, blocked) => netcmd.setPlugins(sources, blocked), stop };
}

/** The reader for the named disc on this system, started; none when no disc is named. */
export function startOwnReaders(daemon: GameSlateDaemon, deps: ReaderDeps, os: Os): OwnReader[] {
    switch (ownReaderFor(os)) {
        case 'process-memory': {
            /* no port here: GAMESLATE_NETCMD_PORT means nothing on Windows (WINMEM-12) */
            const named = namedDisc(process.env);
            if (named?.setting === OLD_DISC_SETTING)
                deps.log(
                    `  The disc is named by ${OLD_DISC_SETTING}, the setting's old name: it's read, but rename it ${DISC_SETTING}.`,
                );
            const discs = named
                ? namedDiscSource(named)
                : searchedDiscSource(
                      deps,
                      new DiscSearch({
                          platforms: PLATFORMS,
                          log: deps.log,
                          switches: deps.switches,
                      }),
                  );
            return [
                newProcessAttach(daemon, discs, deps, os),
                ...newProgramAttach(daemon, deps, os),
            ];
        }
        case 'network-commands': {
            const settings = netcmdSettings(process.env);
            return settings ? [newNetcmdAttach(daemon, settings, deps)] : [];
        }
    }
}
