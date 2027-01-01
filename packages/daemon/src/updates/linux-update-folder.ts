import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { compareVersions, PluginVersionSchema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';
import { AskedSchema, LinuxResultSchema, RESULT_FILE, type LinuxResult } from './linux-result.js';

/*
 * `~/.local/share/mabel/update/`: what the updater on Linux keeps between its runs, and where it works
 * (docs/specs/linux-install.md, LINUXINSTALL-61 to 65). The boxed-in Mabel can read it and can't
 * write it. The key statement's record is beside these (statement-record.ts).
 */

const WORK_FOLDER = 'work';

/* the newest version that was put back: the switch leaves it, and any older one, alone */
const HeldSchema = z.object({ format: z.literal(1), version: PluginVersionSchema }).strict();
/* the install that is being tried: there only while its outcome isn't known */
const AttemptSchema = z
    .object({
        format: z.literal(1),
        asked: AskedSchema,
        version: PluginVersionSchema,
        from: PluginVersionSchema,
    })
    .strict();
export type Attempt = Omit<z.infer<typeof AttemptSchema>, 'format'>;

/** A record of the updater's own that is there and can't be read: nothing is installed on a guess. */
export class UpdateRecordUnreadable extends Error {}

const isMissing = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'ENOENT';

function readRecord<Kept>(file: string, schema: z.ZodType<Kept>): Kept | null {
    try {
        return schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
        if (isMissing(e)) return null; // Recovered: none was kept yet
        throw new UpdateRecordUnreadable(`${path.basename(file)} can't be read`, { cause: e });
    }
}

/* whole or not at all, and on the disk before the next step: a power cut may follow */
function writeRecord(file: string, value: unknown): void {
    const temp = `${file}.new`;
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flush: true });
    replaceFile(temp, file);
    const folder = fs.openSync(path.dirname(file), 'r');
    try {
        fs.fsyncSync(folder);
    } finally {
        fs.closeSync(folder);
    }
}

export class LinuxUpdateFolder {
    constructor(readonly dir: string) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }

    private file(name: string): string {
        return path.join(this.dir, name);
    }

    /** An empty folder for this run's downloads, whatever an earlier run left there. */
    freshWork(): string {
        this.clearWork();
        const work = this.file(WORK_FOLDER);
        fs.mkdirSync(work, { mode: 0o700 });
        return work;
    }

    /** Gives back the room the downloads took, and leaves the folder. */
    emptyWork(): void {
        const work = this.file(WORK_FOLDER);
        if (!fs.existsSync(work)) return;
        for (const name of fs.readdirSync(work))
            fs.rmSync(path.join(work, name), { recursive: true, force: true });
    }

    clearWork(): void {
        fs.rmSync(this.file(WORK_FOLDER), { recursive: true, force: true });
    }

    /** The last result, or null: one that can't be read says nothing, and the next one replaces it. */
    result(): LinuxResult | null {
        try {
            return readRecord(this.file(RESULT_FILE), LinuxResultSchema);
        } catch (e) {
            /* Recovered: it is only shown, and decides nothing but whether it still says "working" */
            console.error('[updates] the last result is unreadable:', e);
            return null;
        }
    }

    say(result: LinuxResult): void {
        writeRecord(this.file(RESULT_FILE), LinuxResultSchema.parse(result));
    }

    attempt(): Attempt | null {
        return readRecord(this.file('attempt.json'), AttemptSchema);
    }

    startAttempt(attempt: Attempt): void {
        writeRecord(this.file('attempt.json'), { format: 1, ...attempt });
    }

    endAttempt(): void {
        fs.rmSync(this.file('attempt.json'), { force: true });
    }

    /** Whether the switch leaves `version` alone. */
    isHeld(version: string): boolean {
        const held = readRecord(this.file('held.json'), HeldSchema);
        return held !== null && compareVersions(version, held.version) <= 0;
    }

    hold(version: string): void {
        if (!this.isHeld(version)) writeRecord(this.file('held.json'), { format: 1, version });
    }
}
