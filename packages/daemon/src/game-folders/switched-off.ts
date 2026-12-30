import path from 'node:path';
import createDebug from 'debug';
import { ANY_SUBFOLDER, isWithin, type ReadPlace } from '@gameslate/sdk';
import { resolvedFolder, writtenPath, type PcGameFolders } from './game-folders.js';
import type { ReadableInputs } from './input-folders.js';

const debug = createDebug('gameslate:switched-off');

/*
 * A folder the player switched off, inside one that is read (docs/specs/plugin-files.md, FILES-43): its
 * files are never read through the folder around it. The other way round, a folder inside a switched-off
 * one is read through its own switch (FILES-44): only what lies inside the folder read from counts here.
 */

/** Why a build from a folder is refused when every file it would read is in a switched-off one. */
export const ALL_INSIDE_OFF =
    'every file maps would be built from there is in a folder that is switched off';

/** The switched-off folders by where they lead, as the folder rule compares paths. */
export const offDirs = (blocked: Iterable<string>, pc: PcGameFolders): string[] =>
    [...blocked].flatMap(name => {
        const leadsTo = writtenPath(resolvedFolder(name, pc, 'saved'), pc.homePath);
        try {
            return [pc.host.ruleForm(leadsTo)];
        } catch (e) {
            /* Recovered: a saved name that leads to no folder (an agreed folder since forgotten, a
             * slip in the file) is no path to Windows' rule. It switches nothing off, as
             * `folderIsBlocked` answers, and must not stop the list or a build */
            debug('%s: %s', name, e instanceof Error ? e.message : String(e));
            return [];
        }
    });

/** Whether what is in `dir` is left out of a read from `from` (both real folders): a switched-off
 * folder holds it, unless that folder is around `from`, whose own switch answers for what is in it: a
 * link out of `from`, back into the folder around it, is that folder's (FILES-44). */
export function isInsideOff(
    at: { dir: string; from: string },
    off: readonly string[],
    pc: Pick<PcGameFolders, 'host'>,
): boolean {
    const [dir, from] = [pc.host.ruleForm(at.dir), pc.host.ruleForm(at.from)];
    return off.some(o => isWithin(dir, o) && !(isWithin(from, o) && isWithin(dir, from)));
}

/** What is read from a folder without the switched-off ones in it: why nothing is, when all of it was
 * in those; `leftOut` says whether any file was. */
export function withoutOff<R extends ReadableInputs>(
    read: R,
    off: readonly string[],
    pc: Pick<PcGameFolders, 'host'>,
): (R & { leftOut: boolean }) | string {
    const real = (dir: string) => read.checkedDirs[dir] ?? dir;
    const isRead = (dir: string) => !isInsideOff({ dir: real(dir), from: read.dir }, off, pc);
    const inputs = read.inputs.filter(f => isRead(path.dirname(f)));
    if (inputs.length === 0 && read.inputs.length > 0) return ALL_INSIDE_OFF;
    return {
        ...read,
        inputs,
        checkedDirs: Object.fromEntries(
            Object.entries(read.checkedDirs).filter(([dir]) => isRead(dir)),
        ),
        leftOut: inputs.length < read.inputs.length,
    };
}

/** A named subfolder's path in the real folder `from`. */
export const subfolderPath = (from: string, sub: string, pc: Pick<PcGameFolders, 'host'>): string =>
    pc.host.join(from, sub);

/** A folder of the list as the switched-off folders inside it leave it: a named subfolder that is one,
 * or is in one, is off; a `*` that reaches one says so. */
export function withOffInside(
    place: ReadPlace,
    from: string,
    off: readonly string[],
    pc: Pick<PcGameFolders, 'host'>,
): ReadPlace {
    if (place.sub === null) return place;
    if (place.sub === ANY_SUBFOLDER) {
        const around = pc.host.ruleForm(from);
        /* a `*` reaches the folders one level in, and no link (FILES-24) */
        return off.some(o => o !== around && path.posix.dirname(o) === around)
            ? { ...place, offInside: true }
            : place;
    }
    const dir = realOf(subfolderPath(from, place.sub, pc), pc);
    return isInsideOff({ dir, from }, off, pc) ? { ...place, blocked: 'folder' } : place;
}

function realOf(dir: string, pc: Pick<PcGameFolders, 'host'>): string {
    try {
        return pc.host.realFolder(dir);
    } catch (e) {
        /* Recovered: a subfolder that isn't here leads nowhere yet: its own path stands for it */
        void e;
        return dir;
    }
}
