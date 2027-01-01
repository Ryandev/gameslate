import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { compareByKey } from '../compare-text.js';
import {
    ProblemRecordSchema,
    ProblemStatusSchema,
    guard,
    plainPluginText,
    type ProblemMessagesResponse,
    type ProblemRecord,
    type ProblemStatus,
    type ProblemView,
} from '@mabelguide/sdk';
import { readPersistedJson } from '../config/boundaries.js';
import { replaceFile } from '../config/replace-file.js';

/*
 * The PC's record of problems (docs/specs/reports.md): core-made records, deduplicated, with the
 * cap decided as each is written (REPORTS-13). Only the first PLACES_PER_SOURCE distinct records
 * of a source can ever go in a report; the page's "reported" mark only changes what Settings
 * shows. Kept in one file in the config folder, written only when what it holds changes.
 * A plugin's own words (REPORTS-26) are kept beside the records in memory only, never in the file.
 */

/** records of one source that may ever go in reports (REPORTS-13) */
export const PLACES_PER_SOURCE = 3;
/** distinct records kept per source, and in all (REPORTS-15) */
export const KEPT_PER_SOURCE = 10;
export const KEPT_IN_ALL = 100;

const StoredSchema = z.object({
    id: z.number().int().min(1),
    /* the order records were first written: never sent, only sorts the list */
    seq: z.number().int().min(0),
    source: z.string().max(200),
    record: ProblemRecordSchema,
    status: ProblemStatusSchema,
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    several: z.boolean(),
});
type Stored = z.infer<typeof StoredSchema>;

const LogFileSchema = z.object({
    nextId: z.number().int().min(1),
    /* each source's places taken under the cap: kept apart, so dropping a record frees none */
    places: z.record(z.string(), z.number().int().min(0)),
    problems: z.array(StoredSchema),
});
type LogFile = z.infer<typeof LogFileSchema>;

/** Which cap a record counts under: a plugin by id, whatever its version, or a core part, each
 * within one core version (REPORTS-13). */
export function sourceOf(record: ProblemRecord, coreVersion: string): string {
    const part = record.source === 'plugin' ? `plugin:${record.plugin.id}` : record.source;
    return `${part}@${coreVersion}`;
}

/* the same record written again: its fields in a fixed order, whatever order they were built in */
function signatureOf(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(signatureOf).join(',')}]`;
    if (typeof value === 'object' && value !== null) {
        const entries = Object.entries(value).sort(compareByKey);
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${signatureOf(v)}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

export interface ProblemLogOptions {
    file: string;
    coreVersion: string;
    /** today, as YYYY-MM-DD (UTC) */
    today?: () => string;
    /** writes the file whole; replaced in tests to count writes */
    write?: (file: string, text: string) => void;
    /** the core's own failures with the log (a file it can't read or write), for the journal */
    log: (line: string) => void;
}

/* a temporary file, then a rename: a crash mid-write never leaves half a file (REPORTS-15) */
function writeWhole(file: string, text: string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text, { mode: 0o600 });
    replaceFile(temp, file);
}

const utcToday = (): string => new Date().toISOString().slice(0, 10);

/* which records go first when a source or the log holds too many: one still to report only
 * when the log holds nothing else to drop (REPORTS-15) */
const DROP_ORDER: Record<ProblemStatus, number> = { 'over-cap': 0, reported: 1, new: 2 };

export class ProblemLog {
    private readonly data: LogFile;
    /** the file is there but isn't a log this core can read: nothing is recorded or written, so
     * the places it holds are neither lost nor given out again (REPORTS-15) */
    readonly unreadable: boolean;
    private readonly today: () => string;
    private readonly write: (file: string, text: string) => void;
    /* each plugin record's latest own words, by its id: in memory only, for the PC's own page */
    private readonly said = new Map<number, string>();

    constructor(private readonly opts: ProblemLogOptions) {
        this.today = opts.today ?? utcToday;
        this.write = opts.write ?? writeWhole;
        const read = readPersistedJson(opts.file, LogFileSchema);
        this.unreadable = read === undefined && fs.existsSync(opts.file);
        if (this.unreadable)
            opts.log(
                `[problems] ${opts.file} can't be read: nothing is recorded until it's deleted`,
            );
        this.data = read ?? { nextId: 1, places: {}, problems: [] };
    }

    /** Writes a record down: a new one takes a place under its source's cap while any is left.
     * `said` is a plugin's own words, kept in memory for the PC's page (REPORTS-26). Returns the
     * record's id in the list, null when the log is unreadable and records nothing. */
    add(input: ProblemRecord, said?: string): number | null {
        const record = ProblemRecordSchema.parse(input);
        /* only a plugin's code speaks for itself: words with a core record are a core bug */
        guard(
            said === undefined || record.source === 'plugin',
            `a ${record.source} record came with a plugin's words`,
        );
        if (this.unreadable) return null;
        const day = this.today();
        const words = said === undefined ? null : plainPluginText(said);
        const known = this.find(record);
        if (known) {
            if (words !== null) this.said.set(known.id, words);
            if (known.day === day && known.several) return known.id;
            known.several = true;
            known.day = day;
            this.save();
            return known.id;
        }
        const source = sourceOf(record, this.opts.coreVersion);
        const taken = this.data.places[source] ?? 0;
        const reportable = taken < PLACES_PER_SOURCE;
        if (reportable) this.data.places[source] = taken + 1;
        const seq = this.data.problems.reduce((max, p) => Math.max(max, p.seq + 1), 0);
        const id = this.data.nextId++;
        if (words !== null) this.said.set(id, words);
        this.data.problems.push({
            id,
            seq,
            source,
            record,
            status: reportable ? 'new' : 'over-cap',
            day,
            several: false,
        });
        this.trim(source);
        this.save();
        return id;
    }

    /** The id of a record the list holds (REPORTS-25's Details), or null. */
    idOf(record: ProblemRecord): number | null {
        return this.find(record)?.id ?? null;
    }

    /* the same record under another core version is that version's to place (REPORTS-13) */
    private find(record: ProblemRecord): Stored | undefined {
        const signature = signatureOf(record);
        const source = sourceOf(record, this.opts.coreVersion);
        return this.data.problems.find(
            p => p.source === source && signatureOf(p.record) === signature,
        );
    }

    /** Marks records reported once the tester opened or copied a report of them. */
    markReported(ids: readonly number[]): void {
        let changed = false;
        for (const p of this.data.problems) {
            if (p.status === 'new' && ids.includes(p.id)) {
                p.status = 'reported';
                changed = true;
            }
        }
        if (changed && !this.unreadable) this.save();
    }

    /** The records as Settings lists them, newest first; a plugin's with no day and no count. */
    views(): ProblemView[] {
        return [...this.data.problems]
            .sort((a, b) => b.seq - a.seq)
            .map(p =>
                p.record.source === 'plugin'
                    ? { id: p.id, record: p.record, status: p.status }
                    : {
                          id: p.id,
                          record: p.record,
                          status: p.status,
                          day: p.day,
                          count: p.several ? 'several' : 'once',
                      },
            );
    }

    /** Each kept plugin record's latest own words, by its id: for the PC's own page only
     * (REPORTS-26), never in `views()` or the file. */
    messages(): ProblemMessagesResponse['messages'] {
        return this.data.problems.flatMap(p => {
            const text = this.said.get(p.id);
            return text === undefined ? [] : [{ id: p.id, text }];
        });
    }

    /* drops past-the-cap records, then reported ones, oldest first, while a source holds too
     * many (never one still to report: a source has at most PLACES_PER_SOURCE of those); then,
     * while the log holds too many, the oldest still to report too, so the list never outgrows
     * what the page takes. A dropped record's place stays taken. */
    private trim(source: string): void {
        const droppable = (inSource: boolean) =>
            this.data.problems
                .filter(p => (inSource ? p.source === source && p.status !== 'new' : true))
                .sort((a, b) => DROP_ORDER[a.status] - DROP_ORDER[b.status] || a.seq - b.seq);
        const drop = (p: Stored) => {
            this.data.problems = this.data.problems.filter(q => q !== p);
            this.said.delete(p.id);
        };
        while (this.data.problems.filter(p => p.source === source).length > KEPT_PER_SOURCE) {
            const first = droppable(true)[0];
            if (!first) break;
            drop(first);
        }
        while (this.data.problems.length > KEPT_IN_ALL) {
            const first = droppable(false)[0];
            if (!first) break;
            drop(first);
        }
    }

    /* a log that can't be written is the core's failure, said in the journal; never the
     * failing plugin's, whose call is what wrote the record */
    private save(): void {
        try {
            this.write(this.opts.file, JSON.stringify(this.data));
        } catch (e) {
            /* Recovered: a failed write is logged; the problems stay in memory and the next save
             * tries again */
            this.opts.log(
                `[problems] ${this.opts.file} wasn't written: ${e instanceof Error ? e.message : String(e)}`,
            );
        }
    }
}
