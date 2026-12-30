import { useCallback, useRef, useState } from 'react';
import { PairingCodeSchema, type PairingCode, type PairingView } from '@mabelguide/sdk';
import { PC_REQUEST_LIMIT_MS } from '../connection/pairing-link.js';
import { askPc, NoAnswerError } from './pairingRequests.js';

/* The code Add a device made, while its page is open (docs/specs/pairing.md, PAIRING-141, 142). */

type Pending = Extract<PairingView, { asker: 'pc' }>['pending'];

/* the PC's own clock ends the code a moment before this page's, by the time its answer took */
const ANSWER_TOOK_MS = 2000;

/* a laptop's sleep stops the one clock, and a set clock moves the other: either may say it is over,
 * as the PC has it */
const clocks = () => ({ steady: performance.now(), wall: Date.now() });

/** `asked`, given up on after a while: a sleeping PC can hold a request open for minutes. Its answer
 * may still come, and is then `late`'s. */
async function within(asked: Promise<PairingCode>, late: (made: PairingCode) => void) {
    let timer = 0;
    let over = false;
    const limit = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
            over = true;
            reject(new NoAnswerError());
        }, PC_REQUEST_LIMIT_MS);
    });
    /* Reported: the race below has said it already, or says it now */
    void asked.then(made => over && late(made)).catch(() => undefined);
    try {
        return await Promise.race([asked, limit]);
    } finally {
        window.clearTimeout(timer);
    }
}

const askForCode = async () => PairingCodeSchema.parse(await askPc('/api/pairing/add', {}));

export function useAddedCode() {
    const [code, setCode] = useState<PairingCode | null>(null);
    const [ranOut, setRanOut] = useState(false);
    const held = useRef<{ id: string; ends: ReturnType<typeof clocks> } | null>(null);
    /* counts the times the page was left: an answer to a press made before that opens nothing */
    const left = useRef(0);
    /* the visit a press of this page is waiting for the PC in, or null */
    const waiting = useRef<number | null>(null);
    const [adding, setAdding] = useState(false);

    /** Asks the PC for a code; null when nothing came of it for this page: a press is already on its
     * way, or the page was left meanwhile, and then `late` is told which code nobody will see. Throws
     * when the PC refused, or didn't answer in time; a code that comes after that is `late`'s too. */
    const make = useCallback(async (late: (id: string) => void): Promise<PairingCode | null> => {
        const visit = left.current;
        if (waiting.current === visit) return null;
        waiting.current = visit;
        setAdding(true);
        setRanOut(false);
        try {
            const made = await within(askForCode(), missed => late(missed.id));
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
            if (waiting.current === visit) {
                waiting.current = null;
                setAdding(false);
            }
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
        setAdding(false);
    }, []);
    return { code, ranOut, adding, make, seen, close };
}
