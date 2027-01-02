import type { Command } from './commands.js';

/*
 * Which Node Mabel runs on (docs/specs/plugin-loading.md, PLUGINLOAD-41): opening a plugin measures the
 * work of its own thread with `process.threadCpuUsage`, which a Node before these lacks. `engines` in the
 * root package.json says the same (tests/node-floor.test.ts). An old Node runs this file: no import that
 * stays in the bundle, and nothing newer than Node 20.
 */

/** The oldest Node of the 22 line, and of the 23 line, that will do; every later one does. */
export const NODE_FLOORS = { 22: '22.19', 23: '23.9' } as const;

/** What a start ends with that can't succeed when it is tried again: the service's
 * `RestartPreventExitStatus=`, so systemd leaves it stopped. */
export const NO_RESTART_EXIT = 98;

/* a command of ours is named here, or this doesn't compile */
const LOADS_PLUGINS: Record<Command, boolean> = {
    daemon: true,
    run: true,
    'extract-assets': true,
    status: false,
    open: false,
    'install-open': false,
    connect: false,
    pairing: false,
    certificate: false,
    drive: false,
    'installer-offer': false,
    'apply-update': false,
};
const LOADS = new Map(Object.entries(LOADS_PLUGINS));

const numbersOf = (version: string): [major: number, minor: number] => {
    const [major = 0, minor = 0] = version.split('.').map(Number);
    return [major, minor];
};

/** The one line for a command that loads plugins on a Node too old for it, or null when it can go on.
 * A word that is no command of ours is taken for one: the developer's build starts the daemon that way. */
export function oldNodeLine(version: string, args: readonly string[]): string | null {
    const loads = LOADS.get(args[0] ?? 'daemon') ?? true;
    if (!loads) return null;
    const [major, minor] = numbersOf(version);
    const floor = major === 23 ? NODE_FLOORS[23] : NODE_FLOORS[22];
    const [floorMajor, floorMinor] = numbersOf(floor);
    if (major > floorMajor || (major === floorMajor && minor >= floorMinor)) return null;
    return `Mabel needs Node ${floor} or newer; this is ${version}. Install Mabel again to get it.`;
}
