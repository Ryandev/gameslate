import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { parsePeBytes } from '../../pe.js';
import type { OpenRefused } from '../os.js';
import type { Kernel32 } from './windows-memory.js';
import { guard, type Failure, type Success } from '@mabelguide/sdk';

/*
 * Knowing a running Windows program before its memory is opened (WINGAME-05, WINGAME-06): the
 * process is opened with the limited query right only, for its file's path and its start time; the
 * file is read once and its build id and sha256 are taken from those very bytes. Nothing here
 * can read the process's memory, and the file's hash is never put in a result, a message or a log.
 */

/** The only right asked before the player's yes: the file's path and the process's start time. */
export const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

/* a drive path or a share's (the daemon's gate refuses a share, with its own words), no control
 * characters, at most Windows' own long-path limit */
const ImagePathSchema = z
    .string()
    .max(32767)
    .regex(/^(?:[A-Za-z]:\\|\\\\)./u, 'a drive or share path')
    .refine(p => [...p].every(c => c.charCodeAt(0) >= 0x20), 'no control characters');

/** A process opened to be told apart, not read. Its handle is kept inside: it stays open until
 * the read handle has been checked, so the process id can't be used again in between
 * (WINGAME-05), and `close` is the only way to let it go. */
export interface OpenedProgram {
    pid: number;
    /** the file the process runs, as Windows gave it (hostile text: shown only cut and cleaned) */
    path: string;
    /** the process's start, a FILETIME: with the id it names one run */
    startTime: bigint;
    close(): void;
}

/** What the daemon identifies a program through: the access is fixed inside, and nothing else
 * of kernel32 is in reach (OSPROC-06). */
export type ProgramOpener = (pid: number) => OpenedProgram | OpenRefused;

/** The opener over `k32`: the limited query right only, for the file's path and start time. */
export const programOpener =
    (k32: Kernel32): ProgramOpener =>
    pid =>
        openProgram(k32, pid);

/** Opens `pid` with the limited query right and asks its path and start time; or why Windows
 * refused (its code read at once, before any other call can change it), or `failed` with no code
 * for an answer it will not use. A handle is closed when anything after the open throws. */
export function openProgram(k32: Kernel32, pid: number): OpenedProgram | OpenRefused {
    const handle = k32.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, pid);
    if (handle === 0n) {
        const code = k32.lastError();
        return { refused: code === 5 ? 'access-denied' : code === 87 ? 'gone' : 'failed', code };
    }
    try {
        return describe(k32, handle, pid);
    } catch (e) {
        k32.closeHandle(handle);
        throw e;
    }
}

function describe(k32: Kernel32, handle: bigint, pid: number): OpenedProgram | OpenRefused {
    const failed = (code?: number): OpenRefused => {
        k32.closeHandle(handle);
        return code === undefined ? { refused: 'failed' } : { refused: 'failed', code };
    };
    const path = k32.imagePath(handle);
    if (path === null) return failed(k32.lastError());
    const startTime = k32.startTime(handle);
    if (startTime === null) return failed(k32.lastError());
    const checked = ImagePathSchema.safeParse(path);
    if (!checked.success || startTime <= 0n) return failed();
    return { pid, path: checked.data, startTime, close: () => k32.closeHandle(handle) };
}

/* well past any game's program (Ship of Harkinian's is 27 MB): a larger file is never hashed */
const MAX_PROGRAM_BYTES = 64 * 1024 * 1024;

/** A program as a list entry names it: the build id in its headers and the sha256 of the file. */
export interface ListedProgram {
    buildId: string;
    sha256: string;
}

/** What the file at the path is, against the entries for its file name. */
export type ProgramFileVerdict<T extends ListedProgram> =
    | Success<'matched', T>
    | Failure<'unreadable' | 'too-large' | 'file-differs'>
    | (Failure<'build-unlisted'> & { buildId: string | null });

/**
 * Reads the file once, and judges those bytes: its build id (from the headers) must be one of
 * `entries`' and its sha256 that entry's. A build id alone is a label any file can carry. The
 * file read is the file at the path now, not what runs (WINGAME-07 checks that in memory).
 */
export function checkProgramFile<T extends ListedProgram>(
    file: string,
    entries: readonly T[],
    read: ReadProgram = readProgramBytes,
): ProgramFileVerdict<T> {
    const bytes = read(file);
    if (!Buffer.isBuffer(bytes)) return bytes;
    const buildId = parsePeBytes(bytes)?.buildId ?? null;
    const entry = entries.find(e => buildId !== null && e.buildId === buildId);
    if (entry === undefined) return { success: false, kind: 'build-unlisted', buildId };
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return sha256 === entry.sha256
        ? { success: true, kind: 'matched', value: entry }
        : { success: false, kind: 'file-differs' };
}

/** Reads a program file whole, from one open (a test gives its own). */
export type ReadProgram = (file: string) => Buffer | Failure<'unreadable' | 'too-large'>;

export function readProgramBytes(file: string): Buffer | Failure<'unreadable' | 'too-large'> {
    let fd: number | null = null;
    try {
        fd = fs.openSync(file, 'r');
        const size = fs.fstatSync(fd).size;
        if (size > MAX_PROGRAM_BYTES) return { success: false, kind: 'too-large' };
        const bytes = Buffer.alloc(size);
        guard(fs.readSync(fd, bytes, 0, size, 0) === size, 'the file ended before its size');
        return bytes;
    } catch (cause) {
        /* Recovered: a file that can't be opened or read is not identified, which refuses it */
        return {
            success: false,
            kind: 'unreadable',
            cause: cause instanceof Error ? cause : new Error('the program file was unreadable'),
        };
    } finally {
        if (fd !== null) fs.closeSync(fd);
    }
}
