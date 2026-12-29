/* A code Add a device made and nobody has spent (PAIRING-11, 75), held in memory only. */
export interface Pending {
    id: string;
    hash: Buffer;
    /* the hash of the eight digits: stored hashed like the link's code, which protects nothing
     * for eight digits (PAIRING-76) */
    shortHash: Buffer;
    /* wrong typed codes counted against this code while it waited (PAIRING-77) */
    typedWrong: number;
    expiresAt: number;
    /* the same end on the wall clock: the monotonic one stops in Linux sleep (PAIRING-83) */
    expiresAtWall: number;
}

/** Ms a code has left: the shorter of its two clocks' answers, so it ends when either says so
 * (PAIRING-83). Zero or less means it has ended. */
export const codeMsLeft = (p: Pending, monotonicNow: number, wallNow: number): number =>
    Math.min(p.expiresAt - monotonicNow, p.expiresAtWall - wallNow);
