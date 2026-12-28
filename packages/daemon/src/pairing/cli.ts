import { PairingCodeSchema, PairingViewSchema, guard } from '@gameslate/sdk';
import { localPage } from '../cli/commands.js';
import { FACTORY_RESET_DONE, FACTORY_RESET_QUESTION } from './factory-reset-words.js';

/*
 * `gameslate pairing` on the PC (docs/specs/pairing.md, PAIRING-10, 18): Add a device, or Factory
 * reset, by asking the GameSlate running on this computer through loopback, as the PC's own
 * page does. Over SSH it is how the gaming PC adds a phone when its browser on the TV isn't at
 * hand (decided 2026-12-18, pairing.md).
 */

export interface PairingCliIo {
    fetch: typeof fetch;
    /** asks a yes/no question on the terminal; resolves the answer as typed */
    ask: (question: string) => Promise<string>;
    say: (line: string) => void;
}

/** What `gameslate pairing` needs besides the terminal. */
export interface PairingRunIo extends PairingCliIo {
    /** what the PC does once a reset is written: opens GameSlate's page, or prints its link
     * (PAIRING-65) */
    afterReset: () => Promise<void>;
}

export const PAIRING_USAGE = `Usage: gameslate pairing [reset [--yes]]
  pairing           add a device: prints a link that pairs it, once, for 15 minutes
  pairing reset     Factory reset: remove every device, the main one too, and every pending code
                    (asks first unless --yes)`;

/** Runs `gameslate pairing …`; the exit code. */
export async function runPairing(
    args: readonly string[],
    port: number,
    io: PairingRunIo,
): Promise<number> {
    const [sub, ...rest] = args;
    if (sub === undefined) return addDevice(port, io);
    if (sub === 'reset' && rest.every(a => a === '--yes')) return reset(port, rest.length > 0, io);
    io.say(PAIRING_USAGE);
    return 2;
}

/** Nothing answered on this computer's port: no GameSlate is running here. */
export class NoAnswerError extends Error {}

/** Asks the GameSlate running on this computer, through loopback as the PC's own page does; its
 * answer, or throws its refusal in its own words. */
export async function askRunningCopy(
    port: number,
    route: string,
    send: typeof fetch,
    init: RequestInit = {},
): Promise<unknown> {
    let res: Response;
    try {
        res = await send(new URL(route, localPage(port)), init);
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new NoAnswerError(`GameSlate didn't answer on this computer's port ${port}: ${why}`);
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
        const said =
            body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
                ? body.error
                : `HTTP ${res.status}`;
        throw new Error(said);
    }
    return body;
}

const post = (port: number, route: string, io: PairingCliIo) =>
    askRunningCopy(port, route, io.fetch, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
    });

async function addDevice(port: number, io: PairingCliIo): Promise<number> {
    try {
        const code = PairingCodeSchema.parse(await post(port, '/api/pairing/add', io));
        io.say(`Add a device (this works once, for ${Math.round(code.expiresInS / 60)} minutes):`);
        io.say(
            `  1. On the new device, open ${code.landingLink} and follow the steps, installing GameSlate's certificate.`,
        );
        io.say(`  2. Then open this link on it: ${code.link}`);
        io.say(
            `  Or, on a page with no address bar (a Home Screen icon), type this code: ${code.shortCode}`,
        );
        return 0;
    } catch (e) {
        /* Recovered: the failure is shown to the person running the command and the command
         * exits non-zero (1) */
        io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
}

async function reset(port: number, yes: boolean, io: PairingRunIo): Promise<number> {
    if (!yes) {
        const answer = await io.ask(`${FACTORY_RESET_QUESTION} [y/N] `);
        if (!/^y(es)?$/i.test(answer.trim())) {
            io.say('Nothing changed.');
            return 1;
        }
    }
    try {
        const view = PairingViewSchema.parse(await post(port, '/api/pairing/reset', io));
        guard(view.asker === 'pc', 'GameSlate didn’t take this as the PC itself.');
        io.say(FACTORY_RESET_DONE);
    } catch (e) {
        /* Recovered: the failure is shown to the person running the command and the command
         * exits non-zero (1) */
        io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
    /* the reset is written: nothing the opening does can undo it or fail the command */
    await io.afterReset();
    return 0;
}
