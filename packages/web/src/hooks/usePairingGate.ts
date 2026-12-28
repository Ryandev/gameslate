import { useCallback, useEffect, useRef, useState } from 'react';
import { PairingViewSchema, type PairingView } from '@gameslate/sdk';
import { dropCarry, shouldOfferHostname } from '../banners/hostSwitch.js';
import { fetchWithin, spendPairingCode, takePairingCode } from '../connection/pairing-link.js';
import { reloadDocument } from '../connection/reload-document.js';
import { forgetPlayer } from '../settings/forget-player.js';

/*
 * Whether this page is let into the app at all (PAIRING-72). An unpaired device that finds GameSlate
 * has a main device gets one page and nothing else: the app is not mounted, so no WebSocket is
 * opened and no request but `GET /api/pairing` (and the spend of a code) is sent. The page never
 * claims by itself: only the app's own opening does (PAIRING-59), and only when this door's own
 * opening read saw GameSlate with no main device.
 */

/* as PAIRING-40's page asks while it waits to be paired */
const UNPAIRED_POLL_MS = 3000;

export type PairingGate =
    /** the PC has not said yet: the page says it is connecting */
    | { kind: 'checking' }
    /** the app is let in; `mayClaim` is whether this door saw no main device (PAIRING-59) */
    | { kind: 'open'; mayClaim: boolean }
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
    /** a link's code is held while the offer to move to the .local name is open (PAIRING-100) */
    heldCode: string | null;
    /** the offer ended with the device staying: the held code is spent here */
    releaseHeld: () => void;
}

/** Who the PC says this page is; null when nothing answered in time or the answer isn't a pairing
 * view (a PC that is off: the app says so itself). */
async function readView(): Promise<PairingView | null> {
    try {
        const res = await fetchWithin('/api/pairing', { cache: 'no-store' });
        return res.ok ? PairingViewSchema.parse(await res.json()) : null;
    } catch {
        /* Recovered: no answer (the PC is off or asleep, or the page is from an icon's copy): the
         * app is let in and shows the PC's state itself, then asks again each time its connection
         * changes. */
        return null;
    }
}

const sawNoMainDevice = (view: PairingView | null): boolean =>
    view !== null && (view.asker === 'unpaired' || view.asker === 'paired') && !view.hasMain;

/** A link's code is spent now, or held while the offer to move to the .local name is open: that
 * offer is made before a link's code is spent, where this address is one it is made at
 * (PAIRING-100), and the move takes the code along (PAIRING-101). */
function useHeldCode(spend: (code: string) => Promise<void>) {
    const [heldCode, setHeldCode] = useState<string | null>(null);
    const held = useRef<string | null>(null);
    const offering = useRef(
        window.location.protocol === 'https:' &&
            shouldOfferHostname(window.location.hostname, localStorage),
    );
    const takeLink = useCallback(
        (code: string) => {
            if (!offering.current) return spend(code);
            held.current = code;
            setHeldCode(code);
            return Promise.resolve();
        },
        [spend],
    );
    const releaseHeld = useCallback(() => {
        offering.current = false;
        const code = held.current;
        held.current = null;
        setHeldCode(null);
        /* nothing to await: `spend` reports its own failure under the field */
        if (code !== null) void spend(code);
    }, [spend]);
    return { heldCode, takeLink, releaseHeld };
}

export function usePairingGate(): PairingGateApi {
    const [gate, setGate] = useState<PairingGate>({ kind: 'checking' });
    const [refused, setRefused] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const spend = useCallback(async (code: string) => {
        setSending(true);
        try {
            const outcome = await spendPairingCode(code, fetchWithin);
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
    const { heldCode, takeLink, releaseHeld } = useHeldCode(spend);
    const started = useRef(false);
    useEffect(() => {
        /* once: React's development mode runs an effect twice */
        if (started.current) return;
        started.current = true;
        /* nothing to await: `spend` and `readView` report their own failures, and the gate's state is the result */
        void (async () => {
            const view = await readView();
            if (view?.asker !== 'unpaired' || !view.hasMain) {
                /* a link's code is the app's to spend and refuse (PAIRING-42): it says so on the
                 * PC itself, or while the PC is unreachable, where the code is still good */
                setGate({ kind: 'open', mayClaim: sawNoMainDevice(view) });
                return;
            }
            setGate({ kind: 'unpaired', hasMain: true });
            /* taken now, not before: a link opened while the door was asking is spent too */
            const code = takePairingCode(window.location, history);
            if (code !== null) await takeLink(code);
        })();
    }, [takeLink]);
    const unpaired = gate.kind === 'unpaired';
    useEffect(() => {
        if (!unpaired) return undefined;
        /* a device found unpaired keeps nothing of the player's, and no carry in its address */
        forgetPlayer();
        dropCarry(window.location, history);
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
            if (code !== null) void takeLink(code);
        };
        window.addEventListener('hashchange', onHash);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('hashchange', onHash);
        };
    }, [unpaired, takeLink]);
    const leave = useCallback((hasMain: boolean) => setGate({ kind: 'unpaired', hasMain }), []);
    return { gate, refused, sending, spend, leave, heldCode, releaseHeld };
}
