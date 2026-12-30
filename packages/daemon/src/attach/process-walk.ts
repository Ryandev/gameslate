import { currentOs, processesOf } from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { matchPluginForPid, type PluginMatch } from './process-match.js';

/** Every descendant of rootPid, breadth first, given each process's children. */
export function descendantPids(rootPid: number, children: ReadonlyMap<number, number[]>): number[] {
    const result: number[] = [];
    const queue = [rootPid];
    for (let cur = queue.shift(); cur !== undefined; cur = queue.shift()) {
        for (const child of children.get(cur) ?? []) {
            result.push(child);
            queue.push(child);
        }
    }
    return result;
}

function readChildrenMap(): Map<number, number[]> {
    const children = new Map<number, number[]>();
    /* the wrapper is Linux only: Windows' view refuses what it needs (stat, command lines) by name, so a
     * wrapper there fails loud instead of finding no descendants */
    const processes = processesOf(currentOs());
    let pids: number[];
    try {
        pids = processes.listPids();
    } catch {
        /* Recovered: the process table can't be listed: no descendants to find. */
        return children;
    }
    for (const pid of pids) {
        const ppid = processes.parentPid(pid);
        if (ppid === null) continue;
        children.set(ppid, [...(children.get(ppid) ?? []), pid]);
    }
    return children;
}

/* The processes of the walk whose path could be read, one at a time (the walk stops at the
 * first game opened). One whose path the system refuses (SETTINGS-531) is left out: not opened,
 * not even by the unclaimed-console check, whatever its command line says. */
export function* matchedWalk(
    rootPid: number,
    plugins: readonly PinnedSource[],
    hashes: ImageHashes,
): Generator<{ pid: number; match: PluginMatch }> {
    for (const pid of [rootPid, ...descendantPids(rootPid, readChildrenMap())]) {
        const matched = matchPluginForPid(pid, plugins, hashes);
        if (matched.kind === 'matched') yield { pid, match: matched.match };
    }
}
