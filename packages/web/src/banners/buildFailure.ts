import type { JobStatus } from '@gameslate/sdk';

/** Why a map build failed in one line (MAP-119): its own reason, else the first part's and how many
 * others failed, else the count. */
export function buildFailureWhy(job: JobStatus): string {
    if (job.error) return job.error;
    const [first] = job.failures;
    if (!first) return `${job.failed} of ${job.total} parts failed`;
    const others = job.failed - 1;
    return `${first.label}: ${first.error}${others > 0 ? ` (and ${others} more)` : ''}`;
}

/** What the player is told once a build failed: the maps on screen are from before it. */
export const EARLIER_MAPS_SHOWN = 'The maps shown are from the earlier build.';
