import fs from 'node:fs';
import { currentOs } from '@gameslate/sources';
import createDebug from 'debug';

const debug = createDebug('gameslate:replace-file');

/* Windows refuses to replace a file that is open, and says so with one of these. GameSlate holds a
 * file it sends only while it reads it, never while a page takes it (ASSETS-69), so the file is
 * free again a moment later; so it is after a virus scanner's or a backup's look. */
const IN_USE_CODES: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** The waits between tries: six tries over 155 ms, then the replace stops. A wait blocks the
 * daemon's one thread (the callers are synchronous), so it is kept to what a read of a
 * file needs: milliseconds (ASSETS-65). */
export const REPLACE_WAITS_MS: readonly number[] = [5, 10, 20, 40, 80];

/** The waits of the asset store, whose writes run in a map build's own worker: the server's
 * thread carries on meanwhile, and a replace needed 148 ms there on a real Windows PC with the
 * server busy, so these run to about 1.1 s (ASSETS-68). */
export const WORKER_REPLACE_WAITS_MS: readonly number[] = [20, 40, 80, 160, 320, 480];

/* said on a page and in a job's notes, so they name no folder and no file; nor do they blame the
 * player's other screens, which are what GameSlate is for */
const IN_USE_TEXT =
    'Windows still had a file open that GameSlate needed to replace. Try again in a moment.';
/** The asset store's words: the player is building maps, and a next build makes only what's missing. */
export const MAP_IN_USE_TEXT =
    'Windows still had a map file open. Build the maps again: what is built is kept.';

/** A replace that stayed refused for the whole wait. Its words are for the player: no path. */
export class FileInUseError extends Error {
    constructor(text: string = IN_USE_TEXT) {
        super(text);
        this.name = 'FileInUseError';
    }
}

export interface ReplaceIo {
    rename?: (from: string, to: string) => void;
    sleepMs?: (ms: number) => void;
    /** the waits between tries; left out, the short ones that stop the daemon's thread */
    waitsMs?: readonly number[];
    /** what the player reads when the file is never free */
    inUseText?: string;
    /** whether this is Windows, the one OS where such a refusal means "in use for the moment";
     * left out, the daemon's OS says (asked only when a refusal comes) */
    windows?: boolean;
}

/* a synchronous wait that leaves the CPU idle; the callers are synchronous */
function sleepRealMs(ms: number): void {
    /* the result only says "timed out", which is the one outcome there can be: nothing notifies it */
    void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function codeOf(error: unknown): string | undefined {
    return error instanceof Error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : undefined;
}

/**
 * Moves `from` over `to` (the same as `fs.renameSync`), waiting out a refusal that means the file
 * is in use at the moment. Any other failure is thrown at once, as it was.
 */
export function replaceFile(from: string, to: string, io: ReplaceIo = {}): void {
    const rename = io.rename ?? fs.renameSync;
    const sleepMs = io.sleepMs ?? sleepRealMs;
    const waitsMs = io.waitsMs ?? REPLACE_WAITS_MS;
    for (let attempt = 0; ; attempt += 1) {
        try {
            rename(from, to);
            return;
        } catch (error) {
            const code = codeOf(error);
            if (code === undefined || !IN_USE_CODES.has(code)) throw error;
            /* elsewhere the same codes mean a real refusal (no right, a busy mount): as it was */
            if (!(io.windows ?? currentOs().desktop.waitsForFileInUse)) throw error;
            const wait = waitsMs[attempt];
            if (wait === undefined) {
                /* Reported: the words go to the page or the job's notes; the cause stays in the log */
                debug('still in use after %d tries: %s', attempt + 1, error);
                throw new FileInUseError(io.inUseText);
            }
            sleepMs(wait);
        }
    }
}
