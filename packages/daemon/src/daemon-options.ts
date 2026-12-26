import type { FetchFn } from './install/fetch-plugin.js';
import type { WindowsProgram } from './attach/windows-programs.js';
import type { PcNames } from './tls/https-service.js';

/* What a daemon is started with (`GameSlateDaemon`'s constructor). */
export interface DaemonOptions {
    port: number;
    webDistDir: string;
    localAssetsDir?: string;
    installedRoot?: string;
    configDir: string;
    /* null: the OS has no endpoint (OSDIR-05) */
    ipcSocketPath: string | null;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts?: readonly string[];
    /** "Let other devices on this network connect": as saved (config.json), and whether the
     * service keeps it on (`GAMESLATE_NETWORK_ACCESS`). Required: a start that forgot the
     * service's setting would lock the gaming PC's phones out (NETWORK-08). */
    network: {
        saved: boolean;
        fixed: boolean;
        /** the developer build: listens on this computer only, and the switch can't turn it on */
        loopbackOnly?: boolean;
    };
    /** the PC games the consent desk knows of (the developer build's own list); absent, the
     * core's (`windows-programs.json`) */
    windowsPrograms?: readonly WindowsProgram[];
    /** the mDNS responder (a test's stand-in records its starts and stops) */
    startMdns?: (fqdn: string, getIp: () => string | null) => () => void;
    /** the PC's https name and address (a test's stand-in for `daemonHttps`'s) */
    pcNames?: () => Promise<PcNames>;
    /** how the PC asks a guide's site whether it can be framed: the public-only fetch (a test's
     * stand-in answers); absent, a saved guide's check is `unknown` */
    guideFetch?: FetchFn;
}
