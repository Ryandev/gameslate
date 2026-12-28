import type { DaemonPaths as Paths } from '../config/daemon-paths.js';

/* what the start says before it goes on, apart from `main` */

export function warnIfIpChanged(from: string | null, now: string | undefined): void {
    if (!from) return;
    console.warn(
        `[WARN] Host LAN IP changed from ${from} to ${now}! ` +
            `Assign a router DHCP reservation or use the .local mDNS URL so browser storage stays on one origin.`,
    );
}

/* a socket path past the OS's limit stops the start, naming it (OSDIR-06, #41) */
export function stopForSocketPath(paths: Paths): void {
    if (paths.ipcPathProblem === null) return;
    console.error(paths.ipcPathProblem);
    process.exit(1);
}
