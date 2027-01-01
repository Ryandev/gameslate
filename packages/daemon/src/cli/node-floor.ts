import { guardNotNull } from '@mabelguide/sdk';

/* Opening a plugin uses `process.threadCpuUsage`, which Node has from 22.19 (LINUXINSTALL-77, #1513).
 * Keep `engines` in the root and the daemon's package.json the same. */
const MIN_MAJOR = 22;
const MIN_MINOR = 19;
export const NODE_FLOOR = `${MIN_MAJOR}.${MIN_MINOR}`;

/** The line to print when `version` (`process.version`) is older than the floor, else `undefined`. */
export function nodeTooOldMessage(version: string): string | undefined {
    const match = /^v?(\d+)\.(\d+)\.\d+/.exec(version);
    guardNotNull(match, () => `Can't read the Node version ${JSON.stringify(version)}`);
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const oldEnough = major < MIN_MAJOR || (major === MIN_MAJOR && minor < MIN_MINOR);
    return oldEnough
        ? `Mabel needs Node ${NODE_FLOOR} or newer; this is ${major}.${minor}`
        : undefined;
}
