import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { Sha256Schema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';
import type { SeenStatement } from './signed-files.js';
import { readUpdateState } from './update-state.js';

/*
 * The newest key statement the updater has verified (PLUGINS-14), kept for the updater
 * (the signed plugin list that once shared it is gone, PLUGINS-107). It lives in a file of its own,
 * `statement.json`, that the updater reads when it checks and only ever raises: the updater writes its whole memory back to `state.json` at every save,
 * which would put an older serial back (a revoked key's statement taken again). `state.json`
 * keeps its `statement` field as it was, so an older build reads it, and is still read as a floor.
 * The file is never inside `update/`, whose unknown files the launcher removes.
 */

const RECORD_FILE = 'statement.json';

const KeyIdSchema = z.string().regex(/^[0-9a-f]{16}$/);

const RecordFileSchema = z
    .object({
        format: z.literal(1),
        serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        sha256: Sha256Schema,
        /** the fingerprint of the release key the statement names (never the key); null: none */
        keyId: KeyIdSchema.nullable(),
    })
    .strict();

/** A verified statement as the record holds it. */
export type RecordedStatement = SeenStatement & { keyId: string | null };

/** The statement that reads as newer: the higher serial, the first on a tie. */
export const higherStatement = <T extends SeenStatement>(
    first: T | null,
    second: T | null,
): T | null => {
    if (!first || !second) return first ?? second;
    return second.serial > first.serial ? second : first;
};

/** The disk refused the record's write (full, read-only, locked). */
export class StatementRecordUnwritable extends Error {}

export interface StatementRecord {
    /** what a statement is checked against: the record's, or `state.json`'s when that is higher
     * (a PC whose updater ran before the record existed). Throws when either can't be read. */
    seen(): SeenStatement | null;
    /** the record's own newest statement with the key it names; null when none was recorded */
    current(): RecordedStatement | null;
    /** raises the record; a statement of the same or a lower serial changes nothing */
    raise(statement: SeenStatement & { keyId?: string | null }): void;
}

function readFile(file: string): RecordedStatement | null {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null; // Recovered: none recorded yet
        throw e;
    }
    const parsed = RecordFileSchema.parse(JSON.parse(text));
    return { serial: parsed.serial, sha256: parsed.sha256, keyId: parsed.keyId };
}

function writeFile(file: string, statement: RecordedStatement): void {
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temp = `${file}.new`;
        const fd = fs.openSync(temp, 'w');
        try {
            const data = RecordFileSchema.parse({ format: 1, ...statement });
            fs.writeFileSync(fd, `${JSON.stringify(data, null, 2)}\n`);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        replaceFile(temp, file);
    } catch (e) {
        throw new StatementRecordUnwritable('the statement record was not written', { cause: e });
    }
}

/** `dir` holds statement.json; `updateDir` holds the updater's state.json (the same by default). */
export function updateStatementRecord(dir: string, updateDir: string = dir): StatementRecord {
    const file = path.join(dir, RECORD_FILE);
    return {
        seen: () => {
            const own = readFile(file);
            const legacy = readUpdateState(updateDir).statement;
            return higherStatement(own, legacy);
        },
        current: () => readFile(file),
        raise(statement) {
            const held = readFile(file);
            if (held && held.serial >= statement.serial) return;
            writeFile(file, { ...statement, keyId: statement.keyId ?? null });
        },
    };
}
