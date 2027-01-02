import fs from 'node:fs';
import { guard } from '@mabelguide/sdk';

/*
 * Automatic updates, of Mabel and of its plugins, are on until the player turns them off. An install
 * that was told `--no-updates` leaves this file, and then a switch nobody has saved is off
 * (docs/specs/linux-install.md, LINUXINSTALL-73). Nothing is read from it, and Mabel never writes or removes
 * it. Each run with the option leaves a new one, which Linux' updater obeys once, over an older saved yes.
 */
export const UPDATES_START_OFF_FILE = 'updates-start-off';

export type StartOff =
    | { kind: 'absent' }
    /** `mark` tells one file from the next: only ever compared for being the same */
    | { kind: 'there'; mark: number }
    | { kind: 'unreadable' };

export function readStartOff(startOffFile: string): StartOff {
    try {
        const found = fs.lstatSync(startOffFile, { throwIfNoEntry: false });
        if (found === undefined) return { kind: 'absent' };
        const mark = Math.floor(found.mtimeMs);
        guard(Number.isSafeInteger(mark), 'its time is no time');
        return { kind: 'there', mark };
    } catch (e) {
        /* Reported: whether it is there isn't known, which never turns updates on */
        console.error(`[updates] ${UPDATES_START_OFF_FILE} can't be looked at:`, e);
        return { kind: 'unreadable' };
    }
}

/** What an updates switch that was never saved is. */
export const updatesStartOn = (startOffFile: string): boolean =>
    readStartOff(startOffFile).kind === 'absent';
