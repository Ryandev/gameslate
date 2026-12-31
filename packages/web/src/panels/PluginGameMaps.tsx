import type { JobStatus } from '@mabelguide/sdk';

/*
 * One line for a build's job, for the page that says what it is doing (the plugin's page, the cog):
 * words only. A game's maps, folders and builds are on the game's page (SETTINGS-376) and its
 * permissions page (SETTINGS-592); the old plugin-page block is gone (SETTINGS-590).
 */

const FINISHED_LABEL = { done: 'Done', failed: 'Failed', cancelled: 'Cancelled' } as const;

/** One line for a job: progress while running, then what it built (or that all was up to date). */
export function jobSummary(job: JobStatus): string {
    if (job.state === 'running') {
        /* MAP-321: a rest names no part, not even the one that finished last */
        const now = job.resting
            ? 'resting'
            : job.building?.length
              ? job.building.join(', ')
              : job.current;
        if (job.gentle) {
            const slow = `Building slowly while you play: ${job.done} of ${job.total || '…'}`;
            return now ? `${slow} · ${now}` : slow;
        }
        return `Building ${job.done} of ${job.total || '…'}${now ? `: ${now}` : ''}`;
    }
    if (job.state === 'done' && job.built === 0 && job.failed === 0 && job.upToDate > 0) {
        return 'Your maps are already built. Nothing needed changing.';
    }
    const upToDate = job.upToDate > 0 ? `, ${job.upToDate} up to date` : '';
    return `${FINISHED_LABEL[job.state]}: ${job.built} built${upToDate}, ${job.failed} failed`;
}
