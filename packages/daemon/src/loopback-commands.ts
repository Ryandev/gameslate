import fs from 'node:fs';
import readline from 'node:readline/promises';
import { runCertificate } from './cli/certificate.js';
import type { Command } from './cli/commands.js';
import { runPairing } from './pairing/cli.js';
import { openRunningCopy } from './config/running-copy.js';
import { runConnect } from './cli/connect.js';
import { runStatus } from './cli/status.js';
import { offerJson } from './install/installer-offer.js';
import { runInstallOpen, startOpener, type InstallOpenIo } from './cli/install-open.js';
import { currentOs } from '@mabelguide/sources';

/* The commands that ask the Mabel running on this computer, through loopback, on the
 * terminal they were typed in. */

/* one question on the terminal (`mabel pairing reset`, `mabel certificate reset`) */
async function ask(question: string): Promise<string> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        return await rl.question(question);
    } finally {
        rl.close();
    }
}

/* who owns the settings folder: null when it can't be read, undefined where the OS has no owners */
function ownerOf(folder: string): number | null | undefined {
    if (process.getuid === undefined) return undefined;
    try {
        return fs.statSync(folder).uid;
    } catch {
        /* Recovered: no owner to match is taken as a mismatch, so nothing is opened (PAIRING-58) */
        return null;
    }
}

/** This computer as the install's opening reads it: the process's environment, the OS's opener
 * and the account the command runs as. A test hands its own. */
export type Host = Pick<InstallOpenIo, 'env' | 'desktop' | 'open' | 'uid'>;

export const thisComputer = (): Host => ({
    env: process.env,
    desktop: currentOs().desktop,
    open: startOpener,
    uid: process.getuid?.(),
});

/** Runs `sub` when it is one of them, printing with `say`: its exit code, or null for a
 * command that isn't. */
export async function runLoopbackCommand(
    sub: Command,
    rest: readonly string[],
    port: number,
    terminal: {
        appDir: string | undefined;
        /** Mabel's settings folder, whose owner the install's page opening checks (PAIRING-58) */
        configDir: string;
        say: (line: string) => void;
        /** Mabel's command as this system has it (`Os.mabelCommand`), for what the commands print */
        command: string;
        /** this computer's screen, opener and account: a test's own, else the real ones */
        host?: Host;
    },
): Promise<number | null> {
    const { appDir, configDir, say, host, command } = terminal;
    const opening = (): InstallOpenIo => ({
        fetch,
        say,
        ...(host ?? thisComputer()),
        settingsOwner: ownerOf(configDir),
    });
    switch (sub) {
        case 'open':
            return openRunningCopy(port, appDir, say);
        case 'install-open':
            return runInstallOpen(port, opening());
        case 'connect':
            return runConnect(port, opening());
        case 'pairing':
            return runPairing(rest, port, {
                fetch,
                ask,
                say,
                command,
                /* a Factory reset started here opens the PC's page as the install does (PAIRING-65) */
                afterReset: async () =>
                    void (await runInstallOpen(port, opening(), { justReset: true })),
            });
        case 'certificate':
            return runCertificate(rest, port, { fetch, ask, say, command });
        case 'status':
            return runStatus(port, { fetch, say, command });
        case 'installer-offer':
            /* asks no daemon: the installer's build runs it from the unpacked bundle (PLUGINS-84) */
            say(offerJson().trimEnd());
            return 0;
        case 'daemon':
        case 'run':
        case 'extract-assets':
        case 'drive':
        case 'apply-update':
            return null;
    }
}
