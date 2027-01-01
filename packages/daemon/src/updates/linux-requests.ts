import fs from 'node:fs';
import path from 'node:path';
import type { LinuxAsked } from '@mabelguide/sdk';

/*
 * How the boxed-in Mabel asks for an update on Linux: an empty file in its runtime folder, which
 * mabel-update.path waits for (docs/specs/linux-install.md, LINUXINSTALL-66). Only whether one of these
 * two names is there counts: Mabel makes them, so nothing in them is read.
 */
export const UPDATE_REQUESTS: Readonly<Record<LinuxAsked, string>> = {
    now: 'update-now',
    idle: 'update-when-idle',
};

/* A link is removed, never followed, and a folder only when it is empty: Mabel can change what is here
 * while this looks, so nothing under a name is ever walked into. Anything else throws, and then
 * nothing is installed. */
function takeAway(file: string): boolean {
    const found = fs.lstatSync(file, { throwIfNoEntry: false });
    if (found === undefined) return false;
    if (found.isDirectory()) fs.rmdirSync(file);
    else fs.unlinkSync(file);
    return true;
}

/** Removes both requests and says what was asked: with both there, it is a tap. */
export function takeRequest(dir: string): LinuxAsked | null {
    const now = takeAway(path.join(dir, UPDATE_REQUESTS.now));
    const idle = takeAway(path.join(dir, UPDATE_REQUESTS.idle));
    if (now) return 'now';
    return idle ? 'idle' : null;
}
