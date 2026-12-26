import {
    checkProgramFile,
    type ReadProgram,
    closeProgram,
    openProgram,
    type Kernel32,
    type OpenedProgram,
} from '@gameslate/sources';
import { programPathProblem, type Candidate, type PathContext } from './windows-program-gate.js';
import type { WindowsProgram } from './windows-programs.js';

/*
 * Exactly this build, before its memory is opened (WINGAME-05, WINGAME-06): a listed running
 * program is opened with the limited query right, its path is judged (WINGAME-04), and its file's
 * build id and sha256 must both be an entry's. The handle of an identified program stays open, so
 * its process id can't be reused until the read handle has been checked; any refusal closes it.
 * The hash is in no result.
 */

/** Why a listed program was not identified: fixed kinds, never a path or a hash. */
export type NotIdentified =
    | { kind: 'not-opened'; refused: 'gone' | 'access-denied' | 'failed'; code?: number }
    | { kind: 'path-refused'; reason: string }
    /** the file's build id isn't listed: the unchecked-version screen (SHELL-32 to 39) */
    | { kind: 'build-unlisted'; buildId: string | null }
    | { kind: 'file-differs' }
    | { kind: 'file-unreadable' };

/** A program that is the listed build: who it is, the file's path (for the consent question,
 * WINGAME-11) and the entry. */
export interface Identified {
    program: OpenedProgram;
    entry: WindowsProgram;
}

export function identifyProgram(
    k32: Kernel32,
    candidate: Candidate,
    ctx: PathContext,
    read?: ReadProgram,
): { identified: Identified } | { not: NotIdentified } {
    const program = openProgram(k32, candidate.process.pid);
    if ('refused' in program) {
        const { refused, code } = program;
        return { not: { kind: 'not-opened', refused, ...(code === undefined ? {} : { code }) } };
    }
    const done = (not: NotIdentified) => {
        closeProgram(k32, program);
        return { not };
    };
    const reason = programPathProblem(program.pid, program.path, ctx);
    if (reason !== null) return done({ kind: 'path-refused', reason });
    const verdict = checkProgramFile(program.path, candidate.entries, read);
    if (verdict.success) return { identified: { program, entry: verdict.value } };
    switch (verdict.kind) {
        case 'build-unlisted':
            return done({ kind: 'build-unlisted', buildId: verdict.buildId });
        case 'file-differs':
            return done({ kind: 'file-differs' });
        case 'unreadable':
        case 'too-large':
            return done({ kind: 'file-unreadable' });
    }
}
