import createDebug from 'debug';

/* What this page asks the PC about pairing (usePairing.ts), and how a failure is told apart: no
 * answer at all, or an answer that refuses. */

const debug = createDebug('mabel:pairing');

/** Said when no answer came. A browser's own words for it ("Load failed") tell a player nothing. */
export const NO_ANSWER =
    "The PC didn't answer. Check that it is on, and that this device is on its network.";
/** Said when an answer came that this page can't read. */
export const UNREADABLE = "This page couldn't read the PC's answer. Reload the page.";

/** A failure with words for the player: the PC's own refusal, or one of this page's. */
export class SaidError extends Error {}

/** No answer came back, or not all of one: the connection dropped, or the PC took too long. */
export class NoAnswerError extends SaidError {
    constructor() {
        super(NO_ANSWER);
    }
}

/** What the page says of a failure: never the browser's own words, which go to the log. */
export function messageOf(e: unknown): string {
    if (e instanceof SaidError) return e.message;
    debug('unreadable: %O', e);
    return UNREADABLE;
}

const reasonOf = async (res: Response): Promise<string> => {
    const body: unknown = await res.json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string')
        return body.error;
    return `HTTP ${res.status}`;
};

/** Only ever the PC the page came from: no other address type-checks. */
type PairingUrl = `/api/pairing${string}` | '/api/restart';

/** The PC's answer: a GET, or a POST with `body`. Throws the PC's refusal in its own words, or a
 * NoAnswerError. */
export async function askPc(url: PairingUrl, body?: object): Promise<unknown> {
    const res = await fetch(
        url,
        body === undefined
            ? { cache: 'no-store' }
            : {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(body),
              },
    ).catch((e: unknown) => {
        /* fetch rejects with a TypeError when nothing answered */
        if (!(e instanceof TypeError)) throw e;
        debug('no answer: %s', e.message);
        throw new NoAnswerError();
    });
    if (!res.ok) throw new SaidError(await reasonOf(res));
    const json: unknown = await res.json().catch((e: unknown) => {
        /* what isn't JSON is an answer; anything else is a connection that dropped halfway */
        throw e instanceof SyntaxError ? e : new NoAnswerError();
    });
    return json;
}

/** How long after a lost read the PC is asked again. */
export const ASK_AGAIN_MS = 1000;

/** Who this page is to the PC. A read that got no answer is asked once more, whoever asks: only a
 * page that manages devices asks on a timer (PAIRING-40). */
export async function readPairing(): Promise<unknown> {
    try {
        return await askPc('/api/pairing');
    } catch (e) {
        if (!(e instanceof NoAnswerError)) throw e;
        /* Recovered: asked again below, whose own failure is the caller's */
        await new Promise(done => window.setTimeout(done, ASK_AGAIN_MS));
        return askPc('/api/pairing');
    }
}

/** The order of a page's reads and its changes, one count for both: what began before the page's last
 * change was answered may say what the PC held before it. Such a read is ignored, and after such a
 * change the PC is asked again (PAIRING-145). */
export interface ReadOrder {
    seq: number;
    /** the claim is on its way (PAIRING-59) */
    claiming: boolean;
    settledAt: number;
}

export const newOrder = (): ReadOrder => ({ seq: 0, claiming: false, settledAt: 0 });

/** A change begins. Call what comes back as its answer comes in: it says whether a later change was
 * answered first, and settles this one. */
export function beginChange(o: ReadOrder): () => 'older' | 'latest' {
    const mine = ++o.seq;
    return () => {
        const older = mine < o.settledAt;
        settle(o);
        return older ? 'older' : 'latest';
    };
}

/** Call as the answer to a change comes in, before it is shown. */
export function settle(o: ReadOrder): void {
    o.settledAt = ++o.seq;
}
