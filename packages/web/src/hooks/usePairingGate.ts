import { useCallback, useEffect, useRef, useState } from 'react';
import { PairingViewSchema, type PairingView } from '@gameslate/sdk';
import { spendPairingCode, takePairingCode } from '../connection/pairing-link.js';
import { reloadDocument } from '../connection/reload-document.js';

/*
 * Whether this page is let into the app at all (PAIRING-72). An unpaired device that finds GameSlate
 * has a main device gets one page and nothing else: the app is not mounted, so no WebSocket is
 * opened and no request but `GET /api/pairing` (and the spend of a code) is sent. The page never
 * claims by itself: only the app's own opening does (PAIRING-59), so a page left open on a
 * guest's phone doesn't become the main device after a factory reset.
 */

/* as PAIRING-40's page asks while it waits to be paired */
const UNPAIRED_POLL_MS = 3000;

export type PairingGate =
    /** the PC has not said yet: nothing is drawn, nothing else is asked */
    | { kind: 'checking' }
    /** the app is let in (it claims, if GameSlate has no main device, or shows the PC off) */
    | { kind: 'open' }
    /** the unpaired page; `hasMain` false says GameSlate was reset */
    | { kind: 'unpaired'; hasMain: boolean };

export interface PairingGateApi {
    gate: PairingGate;
    /** the PC's words for the last code it refused, or what went wrong reaching it */
    refused: string | null;
    /** a code is on its way to the PC */
    sending: boolean;
    /** sends a code (the digits typed, or a link's) to the PC; a paired answer loads the page again */
    spend: (code: string) => Promise<void>;
    /** the app found out it is unpaired (its socket closed): swap it for the page, dropping its state */
    leave: (hasMain: boolean) => void;
}

/** Who the PC says this page is; null when nothing answered or the answer isn't a pairing view
 * (a PC that is off: the app says so itself). */
async function readView(): Promise<PairingView | null> {
    try {
        const res = await fetch('/api/pairing', { cache: 'no-store' });
        return res.ok ? PairingViewSchema.parse(await res.json()) : null;
    } catch {
        /* Recovered: no answer (the PC is off, or the page is from an icon's copy): the app is let in
         * and shows the PC's state itself, then asks again each time its connection changes. */
        return null;
    }
}

export function usePairingGate(): PairingGateApi {
    const [gate, setGate] = useState<PairingGate>({ kind: 'checking' });
    const [refused, setRefused] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const spend = useCallback(async (code: string) => {
        setSending(true);
        try {
            const outcome = await spendPairingCode(code);
            /* a refused code from a device the PC already knows (PAIRING-81) is paired: load again */
            if (outcome.kind === 'paired' || outcome.kind === 'already') reloadDocument();
            else setRefused(outcome.reason);
        } catch (e) {
            /* Reported: the PC answered in words this page can't read; it says so under the field. */
            const why = e instanceof Error ? e.message : String(e);
            setRefused(`The PC's answer couldn't be read: ${why}`);
        } finally {
            setSending(false);
        }
    }, []);
    const started = useRef(false);
    useEffect(() => {
        /* once: React's development mode runs an effect twice, and a link's code is spent once */
        if (started.current) return;
        started.current = true;
        /* nothing to await: `spend` and `readView` report their own failures, and the gate's state is the result */
        void (async () => {
            const code = takePairingCode(window.location, history);
            if (code !== null) await spend(code);
            const view = await readView();
            setGate(
                view?.asker === 'unpaired' && view.hasMain
                    ? { kind: 'unpaired', hasMain: true }
                    : { kind: 'open' },
            );
        })();
    }, [spend]);
    const unpaired = gate.kind === 'unpaired';
    useEffect(() => {
        if (!unpaired) return undefined;
        const ask = () => {
            /* nothing to await: `readView` never rejects, and the gate's state is the result */
            void readView().then(view => {
                if (view === null) return;
                if (view.asker !== 'unpaired') {
                    reloadDocument();
                    return;
                }
                setGate({ kind: 'unpaired', hasMain: view.hasMain });
            });
        };
        const timer = window.setInterval(ask, UNPAIRED_POLL_MS);
        /* a link opened later in this tab changes only the fragment (PAIRING-42) */
        const onHash = () => {
            const code = takePairingCode(window.location, history);
            /* `spend` reports its own failure under the field */
            if (code !== null) void spend(code);
        };
        window.addEventListener('hashchange', onHash);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('hashchange', onHash);
        };
    }, [unpaired, spend]);
    const leave = useCallback((hasMain: boolean) => setGate({ kind: 'unpaired', hasMain }), []);
    return { gate, refused, sending, spend, leave };
}
