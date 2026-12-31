import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { Sha256Schema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';
import { sha256Hex } from '../updates/signed-files.js';

/*
 * What the PC keeps of the plugin list (PLUGINS-17): the highest (statement serial, sequence)
 * seen with that list's sha256 and the fingerprint of the release key that signed it, and the
 * last verified list's own bytes beside it. Written to a new file and renamed, so a power cut
 * leaves the old or the new. A state that can't be read throws and is never reset by itself
 * (fail-loud.md); a write the disk refuses throws `ListStateUnwritable`.
 */

export { updateStatementRecord, type StatementRecord } from '../updates/statement-record.js';

const STATE_FILE = 'plugin-list-state.json';
const KEPT_FILE = 'plugin-list.json';

export const ListStateSchema = z
    .object({
        format: z.literal(1),
        statementSerial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        /** the fingerprint of the release key that signed the list (never the key) */
        releaseKeyId: z.string().regex(/^[0-9a-f]{16}$/),
        sequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        sha256: Sha256Schema,
        checkedAt: z.number().int().nonnegative(),
    })
    .strict();
export type ListState = z.infer<typeof ListStateSchema>;

/** The disk refused a write of the list or its state. */
export class ListStateUnwritable extends Error {}

function writeAtomic(file: string, data: string | Buffer): void {
    const temp = `${file}.new`;
    const fd = fs.openSync(temp, 'w');
    try {
        fs.writeFileSync(fd, data);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    replaceFile(temp, file);
}

const isMissing = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/** The saved state: null on a fresh PC; throws when it is there and can't be read. */
export function readListState(dir: string): ListState | null {
    let text: string;
    try {
        text = fs.readFileSync(path.join(dir, STATE_FILE), 'utf8');
    } catch (e) {
        if (isMissing(e)) return null; // Recovered: a fresh PC has none; the first list sets it
        throw e;
    }
    return ListStateSchema.parse(JSON.parse(text));
}

/** Keeps `bytes` (a list that passed every check) and the state naming it: the list first, the
 * state last, so the state never names a list that isn't on disk. */
export function keepList(dir: string, bytes: Buffer, state: ListState): void {
    const text = `${JSON.stringify(ListStateSchema.parse(state), null, 2)}\n`;
    try {
        fs.mkdirSync(dir, { recursive: true });
        writeAtomic(path.join(dir, KEPT_FILE), bytes);
        writeAtomic(path.join(dir, STATE_FILE), text);
    } catch (e) {
        throw new ListStateUnwritable('the plugin list was not written', { cause: e });
    }
}

/** Where `next` stands against `stored`: below 0 is older, 0 the same pair, above 0 newer.
 * The statement's serial never goes down, whatever the key. Under one key the count goes on
 * by sequence, so a re-issued statement for the same key doesn't let an older list back;
 * under another key a new count starts at any sequence (PLUGINS-16). */
export function pairOrder(stored: ListState, next: ListState): number {
    if (next.statementSerial < stored.statementSerial) return -1;
    if (next.releaseKeyId !== stored.releaseKeyId) return 1;
    return next.sequence - stored.sequence;
}

/** Keeps `bytes` unless the state on disk now (read here, not earlier) holds a higher pair, or the
 * same pair with other bytes (PLUGINS-16, 17): so two checks that read the state before their
 * fetches can't put an older list back. Reads and writes with no await between. Throws when the
 * state can't be read or written. */
export function keepListIfNotLower(
    dir: string,
    bytes: Buffer,
    state: ListState,
): 'kept' | 'old' | 'conflict' {
    const stored = readListState(dir);
    if (stored !== null) {
        const order = pairOrder(stored, state);
        if (order < 0) return 'old';
        if (order === 0 && stored.sha256 !== state.sha256) return 'conflict';
    }
    keepList(dir, bytes, state);
    return 'kept';
}

/** The kept list's bytes when they are the ones `state` names, else null: a crash between the
 * two writes leaves a newer list beside the older state, which the next check puts right. */
export function readKeptBytes(dir: string, state: ListState): Buffer | null {
    let bytes: Buffer;
    try {
        bytes = fs.readFileSync(path.join(dir, KEPT_FILE));
    } catch (e) {
        if (isMissing(e)) return null; // Recovered: no kept list yet, so no entries are known
        throw e;
    }
    return sha256Hex(bytes) === state.sha256 ? bytes : null;
}
