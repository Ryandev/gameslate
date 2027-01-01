import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PluginVersionSchema, ReleaseNotesSchema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';

/*
 * The notes of the newest release a look has found, kept so that the version it installs can still say
 * what is new in it (docs/specs/linux-install.md, LINUXINSTALL-75; docs/specs/updates.md, UPDATES-39). A
 * file of its own: an older Mabel, put back after a failed update, reads `state.json` strictly and would
 * refuse a new field there. Only the last one is kept, and no update depends on it.
 */

const NOTES_FILE = 'release-notes.json';

const KeptNotesSchema = z
    .object({ format: z.literal(1), version: PluginVersionSchema, notes: ReleaseNotesSchema })
    .strict();

export interface ReleaseNotes {
    version: string;
    notes: string;
}

function readNotes(file: string): ReleaseNotes | null {
    try {
        const { version, notes } = KeptNotesSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
        return { version, notes };
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null; // Recovered: none kept yet
        /* Reported: the page shows no notes until the next look has them again */
        console.error(`[updates] ${NOTES_FILE} can't be read:`, e);
        return null;
    }
}

export class KeptNotes {
    private readonly file: string;
    private kept: ReleaseNotes | null;

    constructor(dir: string) {
        this.file = path.join(dir, NOTES_FILE);
        this.kept = readNotes(this.file);
    }

    /** What is new in `version`; null when its notes aren't the ones kept, or say nothing. */
    of(version: string): string | null {
        if (this.kept?.version !== version) return null;
        return this.kept.notes === '' ? null : this.kept.notes;
    }

    /** Keeps them in place of the last ones. */
    keep({ version, notes }: ReleaseNotes): void {
        if (this.kept?.version === version && this.kept.notes === notes) return;
        this.kept = { version, notes };
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            const temp = `${this.file}.new`;
            const data = KeptNotesSchema.parse({ format: 1, version, notes });
            fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`);
            replaceFile(temp, this.file);
        } catch (e) {
            /* Reported: this run still has them; the version they are for shows none until it has looked */
            console.error(`[updates] ${NOTES_FILE} not written:`, e);
        }
    }
}
