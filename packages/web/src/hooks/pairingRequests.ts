import { guard } from '@gameslate/sdk';

/* What this page asks the PC about pairing (usePairing.ts), and how a failure is told apart: no
 * answer at all, or an answer that refuses. */

/** The fetch itself rejected: no answer came back at all (the connection dropped). */
export class NoAnswerError extends Error {}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const reasonOf = async (res: Response): Promise<string> => {
    const body: unknown = await res.json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string')
        return body.error;
    return `HTTP ${res.status}`;
};

/** Only ever the PC the page came from: no other address type-checks. */
type PairingUrl = `/api/pairing${string}`;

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
        throw e instanceof TypeError ? new NoAnswerError(e.message) : e;
    });
    const failure = res.ok ? '' : await reasonOf(res);
    guard(res.ok, () => failure);
    const json: unknown = await res.json();
    return json;
}

/** The order of a page's reads and its changes: a read that began before the page's last change was
 * answered says what the PC held before it, and is ignored. */
export interface ReadOrder {
    seq: number;
    /** the claim is on its way (PAIRING-59) */
    claiming: boolean;
    settledAt: number;
}

export const newOrder = (): ReadOrder => ({ seq: 0, claiming: false, settledAt: 0 });

/** Call as the answer to a change comes in, before it is shown. */
export function settle(o: ReadOrder): void {
    o.settledAt = ++o.seq;
}
