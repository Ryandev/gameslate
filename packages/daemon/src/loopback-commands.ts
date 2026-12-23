import fs from 'node:fs';
import readline from 'node:readline/promises';
import { runCertificate } from './cli/certificate.js';
import type { Command } from './cli/commands.js';
import { runPairing } from './pairing/cli.js';
import { openRunningCopy } from './config/running-copy.js';
import { runStatus } from './cli/status.js';
import { runInstallOpen, startOpener } from './cli/install-open.js';
import { currentOs } from '@gameslate/sources';

/* The commands that ask the GameSlate running on this computer, through loopback, on the
 * terminal they were typed in. */

/* one question on the terminal (`gameslate pairing reset`, `gameslate certificate reset`) */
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

/** Runs `sub` when it is one of them, printing with `say`: its exit code, or null for a
 * command that isn't. */
export async function runLoopbackCommand(
    sub: Command,
    rest: readonly string[],
    port: number,
    terminal: {
        appDir: string | undefined;
        /** GameSlate's settings folder, whose owner the install's page opening checks (PAIRING-58) */
        configDir: string;
        say: (line: string) => void;
    },
): Promise<number | null> {
    const { appDir, configDir, say } = terminal;
    switch (sub) {
        case 'open':
            return openRunningCopy(port, appDir, say);
        case 'install-open':
            return runInstallOpen(port, {
                fetch,
                say,
                open: startOpener,
                env: process.env,
                desktop: currentOs().desktop,
                uid: process.getuid?.(),
                settingsOwner: ownerOf(configDir),
            });
        case 'pairing':
            return runPairing(rest, port, { fetch, ask, say });
        case 'certificate':
            return runCertificate(rest, port, { fetch, ask, say });
        case 'status':
            return runStatus(port, { fetch, say });
        case 'daemon':
        case 'run':
        case 'extract-assets':
        case 'drive':
            return null;
    }
}
