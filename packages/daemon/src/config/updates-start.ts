import fs from 'node:fs';

/*
 * Automatic updates, of Mabel and of its plugins, are on until the player turns them off. An install
 * that was told `--no-updates` leaves this file, and then a switch nobody has saved is off
 * (docs/specs/linux-install.md, LINUXINSTALL-73). Only its being there counts: nothing is read from it,
 * Mabel never writes or removes it, and a saved switch always wins.
 */
export const UPDATES_START_OFF_FILE = 'updates-start-off';

/** What an updates switch that was never saved is. */
export const updatesStartOn = (startOffFile: string): boolean =>
    fs.lstatSync(startOffFile, { throwIfNoEntry: false }) === undefined;
