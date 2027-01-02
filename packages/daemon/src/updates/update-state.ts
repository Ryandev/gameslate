import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { SeenStatementSchema } from './signed-files.js';
import {
    PluginVersionSchema,
    ReleaseNotesSchema,
    Sha256Schema,
    UpdateStatusSchema,
} from '@mabelguide/sdk';

/*
 * What the updater keeps in update/state.json (docs/specs/updates.md, UPDATES-20). A missing file
 * is the first start; one that doesn't parse turns updates off until someone looks, never reset
 * by itself. Written to a new file and renamed over the old, so a power cut leaves one or the
 * other whole.
 */

const STATE_FILE = 'state.json';

export const UpdateStateSchema = z
    .object({
        format: z.literal(1),
        /** the Updates switch */
        on: z.boolean(),
        /** the newest key statement accepted (UPDATES-13) */
        statement: SeenStatementSchema.nullable(),
        lastCheckAt: z.number().int().nonnegative().nullable(),
        /** what the last check found, as Settings shows it */
        outcome: UpdateStatusSchema,
        /** the build in update/next */
        staged: z
            .object({
                version: PluginVersionSchema,
                manifestSha256: Sha256Schema,
                notes: ReleaseNotesSchema,
            })
            .strict()
            .nullable(),
        /** the staged build the daemon handed to the launcher by itself, once (UPDATES-15) */
        handedOver: Sha256Schema.nullable(),
        /** the newest version that ever ran here */
        newestRun: PluginVersionSchema.nullable(),
        /** versions up to this one install only by Install now: the tester went back from it */
        holdThrough: PluginVersionSchema.nullable(),
    })
    .strict();
export type UpdateState = z.infer<typeof UpdateStateSchema>;

export const FIRST_STATE: UpdateState = {
    format: 1,
    /* on unless the tester turned it off (UPDATES-08, decided 2027-01-01); a saved off stays off */
    on: true,
    statement: null,
    lastCheckAt: null,
    outcome: { kind: 'not-checked' },
    staged: null,
    handedOver: null,
    newestRun: null,
    holdThrough: null,
};

/** The saved state; when there is none the first, its switch as the install said (`startsOn`, UPDATES-08).
 * Throws when it can't be read. */
export function readUpdateState(updateDir: string, startsOn = FIRST_STATE.on): UpdateState {
    const file = path.join(updateDir, STATE_FILE);
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { ...FIRST_STATE, on: startsOn };
        throw e;
    }
    return UpdateStateSchema.parse(JSON.parse(text));
}

export function writeUpdateState(updateDir: string, state: UpdateState): void {
    fs.mkdirSync(updateDir, { recursive: true });
    const file = path.join(updateDir, STATE_FILE);
    const temp = `${file}.new`;
    const fd = fs.openSync(temp, 'w');
    try {
        fs.writeSync(fd, `${JSON.stringify(UpdateStateSchema.parse(state), null, 2)}\n`);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
}
