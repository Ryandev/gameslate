import { useCallback, useRef, useState } from 'react';
import { PairingCodeSchema, type PairingCode, type PairingView } from '@gameslate/sdk';
import { askPc } from './pairingRequests.js';

/* The code Add a device made, while its page is open (docs/specs/pairing.md, PAIRING-141, 142). */

type Pending = Extract<PairingView, { asker: 'pc' }>['pending'];

/* the PC's own clock ends the code a moment before this page's, by the time its answer took */
const ANSWER_TOOK_MS = 2000;

/* a laptop's sleep stops the one clock, and a set clock moves the other: either may say it is over,
 * as the PC has it */
const clocks = () => ({ steady: performance.now(), wall: Date.now() });

export function useAddedCode() {
    const [code, setCode] = useState<PairingCode | null>(null);
    const [ranOut, setRanOut] = useState(false);
    const held = useRef<{ id: string; ends: ReturnType<typeof clocks> } | null>(null);
    /* counts the times the page was left: an answer to a press made before that opens nothing */
    const left = useRef(0);
    /* the visit a press of this page is waiting for the PC in, or null */
    const waiting = useRef<number | null>(null);

    /** Asks the PC for a code; null when nothing came of it for this page: a press is already on its
     * way, or the page was left meanwhile, and then `late` is told which code nobody will see. */
    const make = useCallback(async (late: (id: string) => void): Promise<PairingCode | null> => {
        const visit = left.current;
        if (waiting.current === visit) return null;
        waiting.current = visit;
        setRanOut(false);
        try {
            const made = PairingCodeSchema.parse(await askPc('/api/pairing/add', {}));
            if (visit !== left.current) {
                late(made.id);
                return null;
            }
            const { steady, wall } = clocks();
            const lasts = made.expiresInS * 1000 - ANSWER_TOOK_MS;
            held.current = { id: made.id, ends: { steady: steady + lasts, wall: wall + lasts } };
            setCode(made);
            return made;
        } finally {
            if (waiting.current === visit) waiting.current = null;
        }
    }, []);

    /** The codes the PC says wait, or null where this page may not see them: the one on screen goes
     * once it is spent, cancelled or over, or this device may no longer add devices. */
    const seen = useCallback((pending: Pending | null) => {
        const mine = held.current;
        if (mine === null || pending?.some(p => p.id === mine.id) === true) return;
        const now = clocks();
        held.current = null;
        setCode(null);
        setRanOut(
            pending !== null && (now.steady >= mine.ends.steady || now.wall >= mine.ends.wall),
        );
    }, []);

    /** The page was left. */
    const close = useCallback(() => {
        left.current += 1;
        held.current = null;
        setCode(null);
        setRanOut(false);
    }, []);
    return { code, ranOut, make, seen, close };
}
