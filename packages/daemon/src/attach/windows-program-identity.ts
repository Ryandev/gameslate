import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import {
    checkProgramFile,
    type OpenedProgram,
    type ProgramOpener,
    type ReadProgram,
} from '@mabelguide/sources';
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
    /** the file's own name isn't the listed one: a process id used again by another program */
    | { kind: 'name-differs' }
    | { kind: 'file-differs' }
    | { kind: 'file-unreadable' };

const MADE = Symbol('identified');
let make: (program: OpenedProgram, entry: WindowsProgram) => Identified;

/** A program that is the listed build: who it is, the file's path (for the consent question,
 * WINGAME-11) and the entry. Only this file's identification makes one (WINGAME-05): what opens
 * a game for reading takes this and nothing else, so no pid or path of its own choosing reaches
 * it. */
export class Identified {
    static {
        make = (program, entry) => new Identified(MADE, program, entry);
    }

    readonly #made = true;

    /** Whether `value` really is one: made by `identifyProgram`, not an object shaped like one. */
    static isMade(value: unknown): value is Identified {
        return typeof value === 'object' && value !== null && #made in value;
    }

    private constructor(
        made: symbol,
        readonly program: OpenedProgram,
        readonly entry: WindowsProgram,
    ) {
        guard(made === MADE, 'an Identified is made by identifyProgram only');
    }
}

export function identifyProgram(
    open: ProgramOpener,
    candidate: Candidate,
    ctx: PathContext,
    read?: ReadProgram,
): { identified: Identified } | { not: NotIdentified } {
    const program = open(candidate.process.pid);
    if ('refused' in program) {
        const { refused, code } = program;
        return { not: { kind: 'not-opened', refused, ...(code === undefined ? {} : { code }) } };
    }
    try {
        return judge(program, candidate, ctx, read);
    } catch (e) {
        /* the handle is closed whatever went wrong, then the failure goes on */
        program.close();
        throw e;
    }
}

function judge(
    program: OpenedProgram,
    candidate: Candidate,
    ctx: PathContext,
    read: ReadProgram | undefined,
): { identified: Identified } | { not: NotIdentified } {
    const done = (not: NotIdentified) => {
        program.close();
        return { not };
    };
    const where = programPathProblem(program.pid, program.path, ctx);
    if ('refused' in where) {
        if (where.cause) console.error(`[windows-games] ${where.refused}: ${where.cause.message}`);
        return done({ kind: 'path-refused', reason: where.refused });
    }
    /* the file's own name, in any letter case, before it is opened: a process id used again by
     * another program is not read as this one */
    const name = path.win32.basename(where.real).toLowerCase();
    if (!candidate.entries.some(e => e.exeName.toLowerCase() === name))
        return done({ kind: 'name-differs' });
    const verdict = checkProgramFile(where.real, candidate.entries, read);
    if (verdict.success)
        return { identified: make({ ...program, path: where.real }, verdict.value) };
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
