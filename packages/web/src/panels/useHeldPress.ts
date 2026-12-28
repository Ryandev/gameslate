import { useCallback, useState } from 'react';

/*
 * One press of Build maps, held outside the question (FIRSTRUN-91): each yes it takes changes the
 * PC's list, so the question the player pressed may stop being asked (the folder is agreed, the
 * files are allowed) while the press is still going. The facts pressed, busy and the PC's reason
 * stay here until the press settles, so a refusal is said where the player pressed.
 */
export interface Held<F> {
    facts: F;
    busy: boolean;
    problem: string | null;
}

export interface HeldPress<F> {
    held: Held<F> | null;
    /** starts `act` for `facts`; a success lets go, a refusal keeps the facts and says why.
     * Settles with the PC's reason, or null; never rejects. */
    run: (facts: F, act: (facts: F) => Promise<void>) => Promise<string | null>;
    /** lets go of a refused press */
    clear: () => void;
}

export function useHeldPress<F>(): HeldPress<F> {
    const [held, setHeld] = useState<Held<F> | null>(null);
    const run = useCallback(async (facts: F, act: (facts: F) => Promise<void>) => {
        setHeld({ facts, busy: true, problem: null });
        try {
            await act(facts);
        } catch (e: unknown) {
            /* Reported: kept as the press's problem, which the question or the Map's ask shows. */
            const problem = e instanceof Error ? e.message : String(e);
            setHeld({ facts, busy: false, problem });
            return problem;
        }
        setHeld(null);
        return null;
    }, []);
    const clear = useCallback(() => setHeld(null), []);
    return { held, run, clear };
}
