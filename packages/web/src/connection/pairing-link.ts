import { PairingViewSchema } from '@mabelguide/sdk';

/*
 * Opening Add a device's link (PAIRING-11, 12): the code is in the link's fragment, which the
 * browser never sends. The page takes it out of the address bar at once, so it isn't shared on
 * or kept in the history, and sends it to the PC over https.
 */

const PAIR_PARAM = 'pair';

/** What the page says once it has tried the code: the PC paired it or refused it, or never
 * saw it (the code is still good, and may be sent again). */
export type PairingOutcome =
    | { kind: 'paired'; name: string }
    /** the code was refused, but this device is paired already: nothing to tell its owner */
    | { kind: 'already' }
    | { kind: 'refused'; reason: string }
    | { kind: 'unreached'; reason: string };

/** How long the door waits for the PC before it takes it for not answering (PAIRING-72): a sleeping
 * PC can hold a request open for minutes. */
export const PC_REQUEST_LIMIT_MS = 5000;

/** `fetch`, given up on after `PC_REQUEST_LIMIT_MS`: the request rejects, as when nothing answers. */
export async function fetchWithin(...args: Parameters<typeof fetch>): Promise<Response> {
    const [input, init] = args;
    const stop = new AbortController();
    const timer = window.setTimeout(() => stop.abort(), PC_REQUEST_LIMIT_MS);
    try {
        return await fetch(input, { ...init, signal: stop.signal });
    } finally {
        window.clearTimeout(timer);
    }
}

/** Whether this device has a touch screen: the one word of its own that the claim and the spent
 * code carry, so an iPad that reads as a Mac is named an iPad (PAIRING-124). The landing page's
 * own rule. */
export const hasTouchScreen = (): boolean => navigator.maxTouchPoints > 1;

/** The PC's one answer to a code it will not take (the daemon's `CODE_REFUSED`; tests/pairing-
 * refused-words.test.ts holds the two together). */
export const CODE_REFUSED_WORDS =
    "That code didn't work. Check the eight digits, or get a new code on the PC.";

/** What a link's refusal says in place of that (PAIRING-133): somebody who scanned a link never
 * saw eight digits to check. It depends only on how the code came, so it tells a guesser nothing. */
export const LINK_REFUSED_WORDS = "That code didn't work. Get a new code on the PC.";

/** The code a `#pair=…` link carries, taken out of the address bar; null when there is none. */
export function takePairingCode(
    loc: Pick<Location, 'hash' | 'pathname' | 'search'>,
    hist: Pick<History, 'replaceState'>,
): string | null {
    const code = new URLSearchParams(loc.hash.replace(/^#/, '')).get(PAIR_PARAM);
    if (code === null) return null;
    hist.replaceState(null, '', loc.pathname + loc.search);
    return code;
}

/** How many digits a typed code has (PAIRING-75). */
export const CODE_LENGTH = 8;

/** A decimal digit of any script as 0 to 9: each script's ten lie together, its nought first. */
function asciiDigit(digit: string): string {
    const at = digit.codePointAt(0) ?? 0;
    let before = 0;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(at - before - 1))) before++;
    return String(before % 10);
}

/** The code's digits in what was typed or pasted, "1234 5678" say, in whatever script the keyboard
 * has: anything else is dropped, and what follows the eighth (PAIRING-131). */
export const codeDigits = (typed: string): string =>
    (typed.match(/\p{Nd}/gu) ?? []).slice(0, CODE_LENGTH).map(asciiDigit).join('');

/** The words a refusal comes with: the PC's own, or what went wrong reaching it. */
const reasonOf = async (res: Response): Promise<string> => {
    const body: unknown = await res.json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string')
        return body.error;
    return `The PC answered ${res.status}.`;
};

/* whether the PC knows this device already; when it can't say, the refusal is shown (PAIRING-81) */
async function isPairedAlready(send: typeof fetch): Promise<boolean> {
    try {
        const res = await send('/api/pairing');
        const view = PairingViewSchema.safeParse(await res.json());
        return view.success && (view.data.asker === 'paired' || view.data.asker === 'primary');
    } catch {
        /* Recovered: not known, so the caller shows why the code was refused, as before. */
        return false;
    }
}

/** Sends the code to the PC; the device cookie comes back with the answer, out of the page's
 * reach (HttpOnly). */
export async function spendPairingCode(
    code: string,
    send: typeof fetch = fetch,
    /** the code came in a link, not from the field: the PC's one refusal is said without "check the digits" */
    fromLink = false,
): Promise<PairingOutcome> {
    let res: Response;
    try {
        res = await send('/api/pairing/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, touch: hasTouchScreen() }),
        });
    } catch (e) {
        /* Recovered: an unreachable PC is returned as 'unreached' with the reason, which the pairing page shows. */
        return {
            kind: 'unreached',
            reason: `The PC couldn't be reached: ${e instanceof Error ? e.message : String(e)}`,
        };
    }
    if (!res.ok) {
        const said = await reasonOf(res);
        /* the one place the PC's own text is compared: its refusal of a code, which the page
         * words by how the code came; any other reason (a slow-down, a refusal of the route) is
         * relayed as it is */
        const reason = fromLink && said === CODE_REFUSED_WORDS ? LINK_REFUSED_WORDS : said;
        return (await isPairedAlready(send)) ? { kind: 'already' } : { kind: 'refused', reason };
    }
    const view = PairingViewSchema.parse(await res.json());
    if (view.asker !== 'paired')
        return { kind: 'refused', reason: 'The PC didn’t pair this device.' };
    return { kind: 'paired', name: view.name };
}
