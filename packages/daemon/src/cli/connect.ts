import { z } from 'zod';
import { askRunningCopy, NoAnswerError } from '../pairing/cli.js';
import { pageFor, localPage } from './commands.js';
import { elevatedOrOtherAccount, type InstallOpenIo } from './install-open.js';
import { CONNECT_LABEL } from '../tray/menu.js';

/*
 * `gameslate connect` (docs/specs/first-run.md, FIRSTRUN-05): the same act as the tray's
 * "Connect a phone or tablet", for a PC with no tray (Linux). It asks the GameSlate running here
 * over the loopback route, which takes it only from the PC itself (NETWORK-03's checks), then opens
 * the PC's page, which shows the card. With no primary device GameSlate turns nothing on: the page
 * claims, and its button does the rest.
 */

const OutcomeSchema = z.object({
    network: z.enum(['on', 'left-off']),
    problem: z.string().nullable(),
});

export const CONNECT_NO_MAIN =
    'GameSlate has no primary device yet, so nothing was turned on: the page on this PC becomes the primary device, and its button then lets a phone or tablet connect.';

/** Runs `gameslate connect`; the exit code. Opening nothing is not a failure: the link is
 * printed where there is no screen or the opener won't start. */
export async function runConnect(port: number, io: InstallOpenIo): Promise<number> {
    let outcome: z.infer<typeof OutcomeSchema>;
    try {
        outcome = OutcomeSchema.parse(
            await askRunningCopy(port, '/api/connect', io.fetch, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
            }),
        );
    } catch (e) {
        /* Recovered: nothing answering, or a refusal in GameSlate's words, is said and the
         * command exits non-zero */
        if (e instanceof NoAnswerError)
            io.say(`GameSlate isn't running on this computer: nothing answered on port ${port}.`);
        else io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
    if (outcome.problem !== null) io.say(outcome.problem);
    else if (outcome.network === 'left-off') io.say(CONNECT_NO_MAIN);
    await openOrPrint(port, io);
    return outcome.problem === null ? 0 : 1;
}

async function openOrPrint(port: number, io: InstallOpenIo): Promise<void> {
    const link = localPage(port);
    const say = () => io.say(`${CONNECT_LABEL}: open ${link} on this computer.`);
    /* never as root or another account's page (PAIRING-58): the link is printed instead */
    if (!io.desktop.hasScreen(io.env) || elevatedOrOtherAccount(io)) return say();
    try {
        const page = pageFor(port, io.desktop, io.env);
        if (await io.open(page.program, page.url)) return;
    } catch {
        /* Recovered: an opener that can't be found or started is said as the link, never its
         * own message (it may hold a path) */
    }
    say();
}
