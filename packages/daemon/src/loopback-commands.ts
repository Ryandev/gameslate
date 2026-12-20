import readline from 'node:readline/promises';
import { runCertificate } from './cli/certificate.js';
import type { Command } from './cli/commands.js';
import { runPairing } from './pairing/cli.js';
import { openRunningCopy } from './config/running-copy.js';
import { runStatus } from './cli/status.js';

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

/** Runs `sub` when it is one of them, printing with `say`: its exit code, or null for a
 * command that isn't. */
export async function runLoopbackCommand(
    sub: Command,
    rest: readonly string[],
    port: number,
    terminal: { appDir: string | undefined; say: (line: string) => void },
): Promise<number | null> {
    const { appDir, say } = terminal;
    switch (sub) {
        case 'open':
            return openRunningCopy(port, appDir, say);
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
