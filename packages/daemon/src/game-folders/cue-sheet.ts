import fs from 'node:fs';
import path from 'node:path';
import { isWithin } from '@mabelguide/sdk';
import type { PcGameFolders } from './game-folders.js';

/* a cue sheet's tracks: what the disc search checks before it reads any (DISC-06) */

/* every FILE line of a cue sheet, quoted or not: each must pass, whichever the parser reads */
const FILE_LINE = /^\s*FILE\s+(?:"([^"]*)"|(\S+))/gim;

/** Why a found `.cue`'s track names are no disc's (DISC-06), or null: each must be a bare file
 * name beside the cue (no folder part, so no folder link on the way can lead elsewhere) and,
 * where it is there, a plain file that stays in the cue's folder. Never opens a track that
 * fails. */
export function cueProblem(cueText: string, cueDir: string, pc: PcGameFolders): string | null {
    const names = cueTracks(cueText);
    if (names.length === 0) return 'it names no track';
    const realDir = pc.host.ruleForm(pc.host.realFolder(cueDir));
    for (const name of names) {
        if (!plainRelative(name)) return `its track "${name}" isn't a file name beside it`;
        const track = path.join(cueDir, name);
        const stat = fs.lstatSync(track, { throwIfNoEntry: false });
        if (!stat) continue;
        if (!stat.isFile()) return `its track ${name} isn't a plain file`;
        const real = pc.host.ruleForm(fs.realpathSync.native(track));
        if (!isWithin(real, realDir) || real === realDir)
            return `its track ${name} leads out of its folder`;
    }
    return null;
}

/* a bare file name: no folder, drive, root or stream part, and not `.` or `..` */
export function plainRelative(name: string): boolean {
    return name !== '' && name !== '.' && name !== '..' && !/[:\\/]/.test(name);
}

/* the cue's track names, for its cache key: a cue's answer changes with its tracks */
export function cueTracks(cueText: string): string[] {
    return [...cueText.matchAll(FILE_LINE)].map(m => m[1] ?? m[2] ?? '');
}
