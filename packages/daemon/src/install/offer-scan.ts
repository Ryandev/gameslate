import path from 'node:path';
import {
    currentOs,
    PLATFORMS,
    processesOf,
    type MappedPeExecutable,
    type Platform,
} from '@gameslate/sources';
import { neverReadRefusal } from '../attach/never-read.js';
import { argumentsAsPaths } from '../attach/process-match.js';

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
    buildId(pid: number): string | null;
    mappedPe(pid: number): MappedPeExecutable[];
    /** the game ids of the emulators' games on its command line */
    consoleIds(pid: number): string[];
}

export function runningBuildIds(os: ScanOs): Set<string> {
    const ids = new Set<string>();
    for (const pid of os.pids()) {
        try {
            const images = os.mappedPe(pid);
            const refused = neverReadRefusal([os.exePath(pid), ...images.map(i => i.exePath)], []);
            if (refused) continue;
            const own = os.buildId(pid);
            if (own) ids.add(own);
            for (const image of images) if (image.pe.buildId) ids.add(image.pe.buildId);
            for (const id of os.consoleIds(pid)) ids.add(id);
        } catch {
            /* Recovered: a process that exited, or isn't ours to read, has no game to offer for */
        }
    }
    return ids;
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
        buildId: pid => processes.executableBuildId(pid),
        mappedPe: pid => processes.mappedPeExecutables(pid),
        consoleIds: pid => {
            const args = argumentsAsPaths(pid);
            return platforms.flatMap(p => {
                const image = p.identify(args, pid);
                return image ? [image.buildId] : [];
            });
        },
    };
}
