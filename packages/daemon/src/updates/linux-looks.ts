import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { guard, UpdateStatusSchema } from '@mabelguide/sdk';
import { mabelUpdatesStartOn, type PluginUpdateSwitch } from '../config/daemon-config.js';
import { replaceFile } from '../config/replace-file.js';
import { readStartOff, type StartOff } from '../config/updates-start.js';

/*
 * Mabel's own record of updates on Linux, `~/.config/mabel/updates.json`: the switch, and what its last
 * look found (docs/specs/linux-install.md, LINUXINSTALL-74). The updater's records are in the data
 * folder, which the boxed-in Mabel can't write; neither reads the other's as its own.
 */

const LOOKS_FILE = 'updates.json';

const LinuxLooksSchema = z
    .object({
        format: z.literal(1),
        /** the Updates switch; null until someone has saved it (LINUXINSTALL-73) */
        on: z.boolean().nullable(),
        /** the `updates-start-off` last obeyed (LINUXINSTALL-73), by its mark; null for none */
        startOffObeyed: z.number().int().nullable(),
        /** ms since the epoch */
        lastCheckAt: z.number().int().nonnegative().nullable(),
        /** what the last look found */
        outcome: UpdateStatusSchema,
    })
    .strict();
export type LinuxLooks = z.infer<typeof LinuxLooksSchema>;

export const FIRST_LOOKS: LinuxLooks = {
    format: 1,
    on: null,
    startOffObeyed: null,
    lastCheckAt: null,
    outcome: { kind: 'not-checked' },
};

/** The saved record: the first when there is none; throws when it can't be read. */
export function readLooks(dir: string): LinuxLooks {
    let text: string;
    try {
        text = fs.readFileSync(path.join(dir, LOOKS_FILE), 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return FIRST_LOOKS; // Recovered: the first start
        throw e;
    }
    return LinuxLooksSchema.parse(JSON.parse(text));
}

export function writeLooks(dir: string, looks: LinuxLooks): void {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, LOOKS_FILE);
    const temp = `${file}.new`;
    fs.writeFileSync(temp, `${JSON.stringify(LinuxLooksSchema.parse(looks), null, 2)}\n`, {
        flush: true,
    });
    replaceFile(temp, file);
}

/** Whether an install was told `--no-updates` and Mabel hasn't turned the switch off for it yet. */
export const isStillToObey = (looks: LinuxLooks, startOff: StartOff): boolean =>
    startOff.kind === 'there' && startOff.mark !== looks.startOffObeyed;

/** The switch as the disk has it now, for the updater, which runs outside Mabel (LINUXINSTALL-64). Throws
 * when it can't be read. */
export function savedSwitchIsOn(from: PluginUpdateSwitch): boolean {
    for (const name of [LOOKS_FILE, 'config.json']) {
        /* a pipe there would be waited on for ever */
        const found = fs.statSync(path.join(from.configDir, name), { throwIfNoEntry: false });
        guard(found === undefined || found.isFile(), `${name} is no file`);
    }
    const looks = readLooks(from.configDir);
    if (isStillToObey(looks, readStartOff(from.updatesStartOffFile))) return false;
    return looks.on ?? mabelUpdatesStartOn(from);
}
