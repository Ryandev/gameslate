import {
    MakeMainAnswerSchema,
    PairingCodeSchema,
    PairingViewSchema,
    deviceLabel,
    guard,
    type PairingView,
} from '@mabelguide/sdk';
import { localPage } from '../cli/commands.js';
import { FACTORY_RESET_DONE, FACTORY_RESET_QUESTION } from './factory-reset-words.js';

/*
 * `mabel pairing` on the PC (docs/specs/pairing.md, PAIRING-10, 18): Add a device, or Factory
 * reset, by asking the Mabel running on this computer through loopback, as the PC's own
 * page does. Over SSH it is how the gaming PC adds a phone when its browser on the TV isn't at
 * hand (decided 2026-12-18, pairing.md).
 */

export interface PairingCliIo {
    fetch: typeof fetch;
    /** asks a yes/no question on the terminal; resolves the answer as typed */
    ask: (question: string) => Promise<string>;
    say: (line: string) => void;
    /** Mabel's command as this system has it (`Os.mabelCommand`), named in what is printed (LINUXINSTALL-80) */
    command: string;
}

/** What `mabel pairing` needs besides the terminal. */
export interface PairingRunIo extends PairingCliIo {
    /** what the PC does once a reset is written: opens Mabel's page, or prints its link
     * (PAIRING-65) */
    afterReset: () => Promise<void>;
}

export const pairingUsage = (
    command: string,
) => `Usage: ${command} pairing [reset [--yes] | list | main [<id> [--yes]]]
  pairing           add a device: prints a link that pairs it, once, for 15 minutes
  pairing reset     Factory reset: remove every device, the primary one too, and every pending code
                    (asks first unless --yes)
  pairing list      the paired devices: name, when last seen, the primary device, and each id
  pairing main [<id> [--yes]]
                    make a paired device the primary device (asks first unless --yes); with no id,
                    prints the list`;

/** Runs `mabel pairing …`; the exit code. */
export async function runPairing(
    args: readonly string[],
    port: number,
    io: PairingRunIo,
): Promise<number> {
    const [sub, ...rest] = args;
    if (sub === undefined) return addDevice(port, io);
    if (sub === 'reset' && rest.every(a => a === '--yes')) return reset(port, rest.length > 0, io);
    if (sub === 'list' && rest.length === 0) return list(port, io, false);
    if (sub === 'main' && rest.length === 0) return list(port, io, true);
    const [id, ...flags] = rest;
    if (sub === 'main' && id !== undefined && flags.every(a => a === '--yes'))
        return makeMain(port, id, flags.length > 0, io);
    io.say(pairingUsage(io.command));
    return 2;
}

/* a Mabel that takes the question and never answers it is no answer (LINUXINSTALL-57) */
const ANSWER_TIMEOUT_MS = 30 * 1000;

/** Nothing answered on this computer's port: no Mabel is running here. */
export class NoAnswerError extends Error {}

/** Asks the Mabel running on this computer, through loopback as the PC's own page does; its
 * answer, or throws its refusal in its own words. */
export async function askRunningCopy(
    port: number,
    route: string,
    send: typeof fetch,
    init: RequestInit = {},
): Promise<unknown> {
    let res: Response;
    try {
        res = await send(new URL(route, localPage(port)), {
            signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
            ...init,
        });
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new NoAnswerError(`Mabel didn't answer on this computer's port ${port}: ${why}`);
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

const post = (port: number, route: string, io: PairingCliIo, body: object = {}) =>
    askRunningCopy(port, route, io.fetch, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });

async function addDevice(port: number, io: PairingCliIo): Promise<number> {
    try {
        const code = PairingCodeSchema.parse(await post(port, '/api/pairing/add', io));
        io.say(`Add a device (this works once, for ${Math.round(code.expiresInS / 60)} minutes):`);
        io.say(
            `  1. On the new device, open ${code.landingLink} and follow the steps, installing Mabel's certificate.`,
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
        guard(view.asker === 'pc', 'Mabel didn’t take this as the PC itself.');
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

type PcView = Extract<PairingView, { asker: 'pc' }>;
type Device = PcView['devices'][number];

/* a quote of its own can't end the quotes early and write a kind of its own after them */
const quoted = (name: string) => `"${name.replace(/["\\]/g, '\\$&')}"`;

/* a typed name is in quotes and always has the PC's guess after it (PAIRING-139): it passed the
 * PC's rule, so it holds no escape code to rewrite this line with (PAIRING-138) */
const called = (d: Device) =>
    d.givenName === undefined
        ? d.name
        : deviceLabel({ name: d.name, givenName: quoted(d.givenName) });

/* the devices as the PC lists them, asked through loopback as the PC's own page does */
async function pcViewOf(port: number, io: PairingCliIo): Promise<PcView> {
    const view = PairingViewSchema.parse(await askRunningCopy(port, '/api/pairing', io.fetch));
    guard(view.asker === 'pc', 'Mabel didn’t take this as the PC itself.');
    return view;
}

const two = (n: number) => String(n).padStart(2, '0');
/* this computer's own time of day, to the minute */
function seenAt(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** `mabel pairing list`, and `main` with no id (PAIRING-79). */
async function list(port: number, io: PairingCliIo, choosing: boolean): Promise<number> {
    try {
        const { devices } = await pcViewOf(port, io);
        io.say(
            devices.length === 0
                ? 'No device is paired.'
                : `${devices.length} paired ${devices.length === 1 ? 'device' : 'devices'}:`,
        );
        for (const d of devices)
            io.say(
                `  ${d.id}  ${called(d)}  last seen ${seenAt(d.lastSeen)}${d.main ? '  primary device' : ''}`,
            );
        if (choosing && devices.length > 0)
            io.say(`Make one the primary device with: ${io.command} pairing main <id>`);
        return 0;
    } catch (e) {
        /* Recovered: the failure is shown to the person running the command and the command
         * exits non-zero (1) */
        io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
}

const askedAbout = (device: Device, view: PcView) => {
    const old = view.devices.find(d => d.main);
    const then =
        old !== undefined
            ? `${called(old)} stays paired but is no longer the primary device.`
            : view.main === 'pc'
              ? 'The PC’s own browser stops being the primary device.'
              : 'Mabel has no primary device yet: this one becomes it.';
    return `Make ${called(device)} (last seen ${seenAt(device.lastSeen)}) the primary device? ${then} [y/N] `;
};

/** `mabel pairing main <id>`: the PC alone moves the primary device (PAIRING-79). */
async function makeMain(port: number, id: string, yes: boolean, io: PairingCliIo): Promise<number> {
    try {
        const view = await pcViewOf(port, io);
        const chosen = view.devices.find(d => d.id === id);
        if (chosen === undefined) {
            io.say(`No paired device has the id ${id}: see '${io.command} pairing list'.`);
            return 1;
        }
        if (chosen.main) {
            io.say(`${called(chosen)} is already the primary device.`);
            return 0;
        }
        if (!yes) {
            const answer = await io.ask(askedAbout(chosen, view));
            if (!/^y(es)?$/i.test(answer.trim())) {
                io.say('Nothing changed.');
                return 1;
            }
        }
        const moved = MakeMainAnswerSchema.parse(await post(port, '/api/pairing/main', io, { id }));
        guard(moved.view.asker === 'pc', 'Mabel didn’t take this as the PC itself.');
        io.say(`${called(chosen)} is the primary device now.`);
        return 0;
    } catch (e) {
        /* Recovered: the failure is shown to the person running the command and the command
         * exits non-zero (1) */
        io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
}
