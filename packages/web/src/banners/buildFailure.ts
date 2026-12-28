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

/** What a failed build says after its reason (MAP-119): that the maps shown are the earlier
 * build's, only where that holds: an earlier build left maps, and this one built none (a first
 * build has no earlier maps, and a part failed build shows some it made). */
export function failureAfterWhy(job: JobStatus): string {
    const earlierShown = job.earlierMaps === true && job.built === 0;
    return earlierShown ? '. The maps shown are from the earlier build.' : '.';
}
