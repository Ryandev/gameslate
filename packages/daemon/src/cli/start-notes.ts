import type { DaemonPaths as Paths } from '../config/daemon-paths.js';
import type { DaemonConfigFile } from '../config/boundaries.js';
import { loadOrCreateDaemonConfig } from '../config/daemon-config.js';
import { PortTakenError } from '../network/listeners.js';
import { findPrimaryLanIp } from '../network/mdns.js';
import { NO_RESTART_EXIT } from './node-floor.js';

/* what the start says before it goes on, apart from `main` */

/** The daemon's settings, once the PC's routes are read: the address compared with last time's, and
 * named in the warning, is the one the QR code gives (OSNET-07). */
export async function startingConfig(
    configDir: string,
): Promise<{ config: DaemonConfigFile; firstRun: boolean }> {
    /* read for what it keeps: the settings ask getPrimaryLanIp themselves */
    void (await findPrimaryLanIp());
    const { config, ipChangedFrom, firstRun } = loadOrCreateDaemonConfig(configDir);
    warnIfIpChanged(ipChangedFrom, config.lastKnownIp);
    return { config, firstRun };
}

function warnIfIpChanged(from: string | null, now: string | undefined): void {
    if (!from) return;
    console.warn(
        `[WARN] Host LAN IP changed from ${from} to ${now}! ` +
            `Assign a router DHCP reservation or use the .local mDNS URL so browser storage stays on one origin.`,
    );
}

/** The exit code of a start that found its port taken (Linux's EADDRINUSE errno). The service unit's
 * `RestartPreventExitStatus=` names it, so systemd doesn't restart a start that can't succeed
 * (LINUXINSTALL-38). */
export const PORT_TAKEN_EXIT = NO_RESTART_EXIT;

/* the start, with a taken port said in one line and ended with its own exit code, no trace */
export async function startOrStop(
    start: () => Promise<void>,
    exit: (code: number) => void = code => process.exit(code),
): Promise<void> {
    try {
        await start();
    } catch (error) {
        if (!(error instanceof PortTakenError)) throw error;
        /* Reported: the line below is what the player reads, and the exit code is the service's */
        console.error(`${error.message}.`);
        exit(PORT_TAKEN_EXIT);
    }
}

/* a socket path past the OS's limit stops the start, naming it (OSDIR-06, #41) */
export function stopForSocketPath(paths: Paths): void {
    if (paths.ipcPathProblem === null) return;
    console.error(paths.ipcPathProblem);
    process.exit(1);
}
