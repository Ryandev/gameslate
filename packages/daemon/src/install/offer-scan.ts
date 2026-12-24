import path from 'node:path';
import {
    currentOs,
    monotonicMs,
    OsUnsupportedError,
    PLATFORMS,
    processesOf,
    type MappedPeExecutable,
    type Platform,
} from '@gameslate/sources';
import { isGameSlateItself, neverReadRefusal, ownNodePath } from '../attach/never-read.js';
import { argumentsAsPaths } from '../attach/process-match.js';
import { KNOWN_PLUGINS } from './known-plugins.js';
import { InstallOffers } from './offers.js';
import type { KnownPlugin } from '@gameslate/sdk';

/*
 * The build ids of the programs this user is running, for the install offer (SETTINGS-101, 123):
 * a program's own build id, the build ids of the Windows programs mapped into it, and the id of
 * the game an emulator was started with. Read as the attach scan reads them, and kept only here:
 * nothing read is sent, stored or named in a log. A never-readable program (SETTINGS-104) is not
 * looked at.
 */

/** What the scan reads of a process, replaced in tests. */
export interface ScanOs {
    pids(): number[];
    exePath(pid: number): string;
    /** GameSlate by identity (SETTINGS-104): its own process, a wrapper, its own Node */
    isGameSlate(pid: number, exePath: string): boolean;
    buildId(pid: number): string | null;
    mappedPe(pid: number): MappedPeExecutable[];
    /** the game ids of the emulators' games on its command line */
    consoleIds(pid: number): string[];
}

/* a process that exited between the list and the read, or isn't this user's to read: no game */
const GONE_OR_NOT_OURS = new Set(['ENOENT', 'ESRCH', 'ENOTDIR', 'EACCES', 'EPERM']);

function goneOrNotOurs(e: unknown): boolean {
    return (
        e instanceof Error &&
        !(e instanceof OsUnsupportedError) &&
        'code' in e &&
        typeof e.code === 'string' &&
        GONE_OR_NOT_OURS.has(e.code)
    );
}

export function runningBuildIds(os: ScanOs): Set<string> {
    const ids = new Set<string>();
    for (const pid of os.pids()) {
        try {
            /* what is refused by name or identity is decided before its memory map is read */
            const exePath = os.exePath(pid);
            if (os.isGameSlate(pid, exePath) || neverReadRefusal([exePath], [])) continue;
            const images = os.mappedPe(pid);
            if (
                neverReadRefusal(
                    images.map(i => i.exePath),
                    [],
                )
            )
                continue;
            const own = os.buildId(pid);
            if (own) ids.add(own);
            for (const image of images) if (image.pe.buildId) ids.add(image.pe.buildId);
            for (const id of os.consoleIds(pid)) ids.add(id);
        } catch (e) {
            /* Recovered: only a process that exited or isn't ours to read has no game to offer for;
             * any other failure (an OS that can't be read at all) is not hidden as "exited" */
            if (!goneOrNotOurs(e)) throw e;
        }
    }
    return ids;
}

/** `runningBuildIds` only where the daemon may look at this machine's games: not with
 * GAMESLATE_DIRECT_ATTACH=0 (demo runs mustn't touch them), and not where there is no /proc to read
 * (Windows: its processes can't be listed with their paths, so no offer is made there). */
export function runningBuildIdsWhen(on: boolean, os: () => ScanOs): Set<string> {
    return on ? runningBuildIds(os()) : new Set();
}

/** The offer over the core's index and this PC's programs; `scanning` false (direct attach off,
 * or a PC with no /proc to read) looks at no program. */
export function machineOffers(
    uninstalled: () => readonly KnownPlugin[],
    scanning: boolean,
): InstallOffers {
    return new InstallOffers({
        index: KNOWN_PLUGINS,
        uninstalled,
        runningBuildIds: () => runningBuildIdsWhen(scanning, machineScan),
        now: monotonicMs,
    });
}

/** The id of each game the emulators' platforms find on a command line; one console failing to
 * read must not hide the others, as the attach scan treats it. */
export function consoleGameIds(
    platforms: readonly Platform[],
    args: string[],
    pid: number,
): string[] {
    return platforms.flatMap(p => {
        try {
            const image = p.identify(args, pid);
            return image ? [image.buildId] : [];
        } catch {
            /* Recovered: a game that can't be read has no offer */
            return [];
        }
    });
}

/** The scan over this machine's processes: this user's, not GameSlate itself. */
export function machineScan(platforms: readonly Platform[] = PLATFORMS): ScanOs {
    const processes = processesOf(currentOs());
    const myUid = process.getuid ? process.getuid() : -1;
    return {
        pids: () =>
            processes.listPids().filter(pid => {
                if (pid === process.pid || pid <= 2) return false;
                try {
                    return myUid < 0 || processes.ownerUid(pid) === myUid;
                } catch {
                    /* Recovered: the process exited between listing and stat */
                    return false;
                }
            }),
        exePath: pid => path.resolve(processes.exePath(pid)),
        isGameSlate: (pid, exePath) =>
            isGameSlateItself(pid, exePath, processes.commandLine(pid), ownNodePath()),
        buildId: pid => processes.executableBuildId(pid),
        mappedPe: pid => processes.mappedPeExecutables(pid),
        consoleIds: pid => {
            const args = argumentsAsPaths(pid);
            return consoleGameIds(platforms, args, pid);
        },
    };
}
