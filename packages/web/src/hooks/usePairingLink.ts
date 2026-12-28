import { useCallback, useEffect, useMemo, useState } from 'react';
import { spendPairingCode, takePairingCode } from '../connection/pairing-link.js';
import { useLatest } from './useLatest.js';

/** Where a code this page has sent stands; `n` orders the codes by when they were last opened.
 * A code the PC never answered isn't kept: opened again, it's sent again. */
type Spend =
    | { state: 'asking'; n: number }
    | { state: 'paired'; name: string }
    | { state: 'refused'; reason: string };
const spent = new Map<string, Spend>();
/* the code opened last, across the page (React's development mode runs the effect twice): only
 * its answer is said, so an older one landing late says nothing */
let latest = 0;

/** What the page says once Add a device's link paired it (PAIRING-11). */
export const pairedWords = (name: string) =>
    `This device is paired as ${name}: it can install plugins and build maps.`;

export interface PairingLinkApi {
    /** why the last code paired nothing, until it's dismissed or a later code pairs (PAIRING-42) */
    refused: string | null;
    /** how many codes this page has paired with, or may have (an answer that couldn't be
     * read): Settings asks the PC again on each (PAIRING-40) */
    paired: number;
    dismiss: () => void;
}

/**
 * Takes a `#pair=…` code out of the address bar and spends it: on arrival, and when a pairing
 * link is opened in this tab later, which changes only the fragment (PAIRING-11, 12, 42). A
 * pairing is said in passing; a refusal stays on screen.
 */
export function usePairingLink(flashToast: (msg: string) => void): PairingLinkApi {
    const first = useMemo(() => takePairingCode(window.location, history), []);
    const [refused, setRefused] = useState<string | null>(null);
    const [paired, setPaired] = useState(0);
    const toast = useLatest(flashToast);
    useEffect(() => {
        const say = (n: number, reason: string | null) => {
            if (n === latest) setRefused(reason);
        };
        const spend = (code: string | null) => {
            if (code === null) return;
            /* once per code: React's development mode runs an effect twice, and a second spend
             * would be refused and counted as a wrong code; a link opened again says its answer
             * again, or waits for it */
            const before = spent.get(code);
            if (before?.state === 'asking') latest = before.n;
            if (before?.state === 'refused') setRefused(before.reason);
            if (before?.state === 'paired') {
                setRefused(null);
                toast.current(pairedWords(before.name));
            }
            if (before !== undefined) return;
            const n = ++latest;
            spent.set(code, { state: 'asking', n });
            void spendPairingCode(code)
                .then(outcome => {
                    switch (outcome.kind) {
                        case 'unreached':
                            spent.delete(code);
                            return say(n, outcome.reason);
                        case 'refused':
                            spent.set(code, { state: 'refused', reason: outcome.reason });
                            return say(n, outcome.reason);
                        case 'already':
                            /* asked again if it's opened again: the device may be removed by then */
                            spent.delete(code);
                            return say(n, null);
                        case 'paired':
                            spent.set(code, { state: 'paired', name: outcome.name });
                            setPaired(p => p + 1);
                            say(n, null);
                            return toast.current(pairedWords(outcome.name));
                    }
                })
                .catch((e: unknown) => {
                    /* the PC answered, but not in words this page reads: it may have paired, so
                     * Settings asks it */
                    const reason = `The PC's answer couldn't be read: ${e instanceof Error ? e.message : String(e)}`;
                    spent.set(code, { state: 'refused', reason });
                    setPaired(p => p + 1);
                    say(n, reason);
                });
        };
        spend(first);
        const onHash = () => spend(takePairingCode(window.location, history));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [first, toast]);
    const dismiss = useCallback(() => setRefused(null), []);
    return { refused, paired, dismiss };
}
