import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { z } from 'zod';

/*
 * Reading a BizHawk run's folder from WSL while BizHawk writes it (bizhawk-run.ts), through
 * the hiccups of WSL's 9P mount of C: under load.
 */

/** The run folder's files, which BizHawk writes on C: and WSL reads over its 9P mount. */
export interface RunFiles {
    /** a file's size in bytes; undefined when there is no such file */
    size: (file: string) => number | undefined;
    read: (file: string) => string;
    readBytes: (file: string) => Buffer;
    copy: (from: string, to: string) => void;
}

export const nodeRunFiles: RunFiles = {
    size: file => fs.statSync(file, { throwIfNoEntry: false })?.size,
    read: file => fs.readFileSync(file, 'utf8'),
    readBytes: file => fs.readFileSync(file),
    copy: (from, to) => fs.copyFileSync(from, to),
};

/** What reading a run folder needs: its files, and a way to wait between tries. */
export interface RunReader {
    files: RunFiles;
    sleep: (ms: number) => Promise<void>;
}

const debug = createDebug('gameslate:drive');

/*
 * The errno codes a read of the run folder retries. WSL 2 reaches C: over 9P, and under load a
 * 9P request can fail: the kernel's client reports EIO, though the file is whole and the next
 * read works (2026-12-07, a log.txt read ended a run). EAGAIN means "try again" by definition.
 * Every other code (ENOENT, EACCES, EISDIR, ENOSPC…) says something true about the file, so it
 * fails at once.
 */
const TRANSIENT_READ_CODES: ReadonlySet<string> = new Set(['EIO', 'EAGAIN']);
const READ_ATTEMPTS = 5;
const READ_RETRY_MS = 1000;

/**
 * The tool lost sight of the run (its folder or its process) without BizHawk having failed:
 * BizHawk is left playing, never stopped on a hiccup of WSL's.
 */
export class LostSightError extends Error {}

const errnoCode = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string' ? e.code : undefined;

/** `read()`, retried a few times on a transient errno; anything else throws at once. */
export async function readRetrying<T>(
    host: { sleep: (ms: number) => Promise<void> },
    what: string,
    read: () => T,
): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return read();
        } catch (e) {
            const code = errnoCode(e);
            if (code === undefined || !TRANSIENT_READ_CODES.has(code)) throw e;
            if (attempt >= READ_ATTEMPTS)
                throw new LostSightError(
                    `reading ${what} failed ${READ_ATTEMPTS} times (${code})`,
                    { cause: e },
                );
            debug('reading %s: %s, try %d of %d', what, code, attempt, READ_ATTEMPTS);
            await host.sleep(READ_RETRY_MS);
        }
    }
}

export const sizeOf = (r: RunReader, file: string) =>
    readRetrying(r, file, () => r.files.size(file));
export const textOf = (r: RunReader, file: string) =>
    readRetrying(r, file, () => r.files.read(file));
export const bytesOf = (r: RunReader, file: string) =>
    readRetrying(r, file, () => r.files.readBytes(file));
export const copyOf = (r: RunReader, from: string, to: string) =>
    readRetrying(r, from, () => r.files.copy(from, to));

/*
 * What a run was started for, beside its outputs, so `--collect` files them where the run would
 * have: the same snapshot folder and log name, and the BizHawk to wait for.
 */
const RunRecordSchema = z.object({
    snapshotDir: z.string(),
    resumeFrom: z.number().int().positive().optional(),
    pid: z.number().int().positive(),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

const RUN_RECORD = 'run.json';

export function writeRunRecord(outDir: string, record: RunRecord): void {
    fs.writeFileSync(path.join(outDir, RUN_RECORD), `${JSON.stringify(record)}\n`);
}

/** The run's record; undefined when the folder holds none (no such run, or one from before it). */
export async function findRunRecord(r: RunReader, outDir: string): Promise<RunRecord | undefined> {
    const file = path.join(outDir, RUN_RECORD);
    if ((await sizeOf(r, file)) === undefined) return undefined;
    const json: unknown = JSON.parse(await textOf(r, file));
    return RunRecordSchema.parse(json);
}
