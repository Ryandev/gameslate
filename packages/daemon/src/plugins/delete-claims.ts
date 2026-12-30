import type { JobStatus } from '@mabelguide/sdk';

/* The games whose built maps are being deleted (SETTINGS-714): no build starts in one, and a second
 * delete of it is refused. */
export class DeleteClaims {
    private readonly claimed = new Set<string>();

    /** `onOver`: a delete has ended, whatever came of it. */
    constructor(private readonly onOver: () => void = () => {}) {}

    has(gameId: string): boolean {
        return this.claimed.has(gameId);
    }

    /** Claims `gameId` for a delete, in the same tick as asking whether `job`, the one running now,
     * is its build: the way to say the delete is over, or why it can't start. */
    claim(gameId: string, job: JobStatus | null): 'building' | 'deleting' | (() => void) {
        if (job?.state === 'running' && job.gameId === gameId) return 'building';
        if (this.claimed.has(gameId)) return 'deleting';
        this.claimed.add(gameId);
        return () => {
            this.claimed.delete(gameId);
            this.onOver();
        };
    }
}
