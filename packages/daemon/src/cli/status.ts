import { NetworkAccessResponseSchema, PairingViewSchema } from '@mabelguide/sdk';
import { statusLines } from './commands.js';
import { askRunningCopy, NoAnswerError } from '../pairing/cli.js';

/*
 * `mabel status` (docs/specs/pairing.md, PAIRING-20): where the Mabel running on this
 * computer stands, asked through loopback as the PC's own page asks, so the pairing codes
 * waiting and a failed minute check are the running copy's, not a guess from the files.
 */

export interface StatusCliIo {
    fetch: typeof fetch;
    say: (line: string) => void;
    /** Mabel's command as this system has it (`Os.mabelCommand`) */
    command: string;
}

/** Prints where Mabel stands; the exit code. */
export async function runStatus(port: number, io: StatusCliIo): Promise<number> {
    try {
        const network = NetworkAccessResponseSchema.safeParse(
            await askRunningCopy(port, '/api/network', io.fetch),
        );
        const pairing = PairingViewSchema.safeParse(
            await askRunningCopy(port, '/api/pairing', io.fetch),
        );
        if (!network.success || !pairing.success) {
            io.say(unreadable(port));
            return 1;
        }
        const lines = statusLines(network.data, pairing.data, port, io.command);
        for (const line of ['Mabel links:', ...lines]) io.say(line);
        return 0;
    } catch (e) {
        /* Recovered: nothing answering is said as 'not running', any other failure is shown, and
         * the command exits non-zero */
        if (e instanceof NoAnswerError)
            io.say(`Mabel isn't running on this computer: nothing answered on port ${port}.`);
        else io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
}

/** What a Mabel of another version, or another program on the port, gets. */
export function unreadable(port: number): string {
    return `Mabel answered on port ${port}, but not in a form this version reads.`;
}
