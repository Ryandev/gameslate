import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { replaceFile } from '../config/replace-file.js';

/*
 * When the plugin list was last asked for, and how it went (PLUGINS-17, 21): a file of its own,
 * never `plugin-list-state.json`, which names only the kept list. It is what makes an expired or
 * old list asked for once a day and not at every start. A damaged file is an outcome the caller
 * reads, not a throw: the next check writes a good one over it.
 */

const LAST_CHECK_FILE = 'plugin-list-last-check.json';

/* the core's own words only: a list's or a plugin's text never reaches this file */
const OutcomeSchema = z.enum(['current', 'unreachable', 'old', 'expired', 'refused']);
export type LastCheckOutcome = z.infer<typeof OutcomeSchema>;

const LastCheckSchema = z
    .object({
        format: z.literal(1),
        at: z.number().int().nonnegative(),
        outcome: OutcomeSchema,
        /** the refusal's own id (`list-signature`), for outcome `refused` only */
        reason: z
            .string()
            .regex(/^[a-z-]{1,40}$/)
            .nullable(),
    })
    .strict();
export type LastCheck = Omit<z.infer<typeof LastCheckSchema>, 'format'>;

export type LastCheckRead =
    { kind: 'none' } | { kind: 'read'; check: LastCheck } | { kind: 'damaged' };

export function readLastCheck(dir: string): LastCheckRead {
    let text: string;
    try {
        text = fs.readFileSync(path.join(dir, LAST_CHECK_FILE), 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return { kind: 'none' }; // Recovered: never checked
        /* Reported: a file that can't be opened is damaged, an outcome the caller counts as due */
        return { kind: 'damaged' };
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        /* Reported: unparseable bytes are the outcome `damaged` */
        return { kind: 'damaged' };
    }
    const parsed = LastCheckSchema.safeParse(json);
    if (!parsed.success) return { kind: 'damaged' };
    const { at, outcome, reason } = parsed.data;
    return { kind: 'read', check: { at, outcome, reason } };
}

/** Writes the record to a new file and renames it. `unwritable` when the disk refuses. */
export function writeLastCheck(dir: string, check: LastCheck): 'written' | 'unwritable' {
    const file = path.join(dir, LAST_CHECK_FILE);
    const temp = `${file}.new`;
    try {
        const text = `${JSON.stringify(LastCheckSchema.parse({ format: 1, ...check }), null, 2)}\n`;
        fs.mkdirSync(dir, { recursive: true });
        const fd = fs.openSync(temp, 'w');
        try {
            fs.writeFileSync(fd, text);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        replaceFile(temp, file);
        return 'written';
    } catch (e) {
        if (e instanceof z.ZodError) throw e;
        /* Reported: the caller says the check's time was not kept */
        return 'unwritable';
    }
}
