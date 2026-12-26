import type { JobStatus } from '@gameslate/sdk';
import { runOutcome, type JobEvent, type JobResult } from '../assets/job.js';
import { LISTING_FAILED } from '../assets/job-listing.js';

const MAX_FAILURES_SHOWN = 20;

/** What the cog says of a job that ended with `e`: a listing the plugin couldn't make says the
 * file isn't the game's (SETTINGS-149), any other failure its own words. */
export function jobFailureWords(e: unknown, title: string): string {
    if (e instanceof Error && e.message === LISTING_FAILED) return `This isn't a ${title} file.`;
    return e instanceof Error ? e.message : String(e);
}

/** How a finished run ends the status. A listing that found nothing built nothing and kept
 * nothing: that is a failure that says so, not a finished build (SETTINGS-148). */
export function endStatus(status: JobStatus, result: JobResult, title: string): void {
    endRunningFields(status);
    status.state = runOutcome(result);
    if (status.state === 'done' && result.built === 0 && result.upToDate === 0) {
        status.state = 'failed';
        status.error = `Nothing in that folder is a ${title} file.`;
    }
}

/** Drops what only a running job says: the part in hand, the parts being built, a rest. */
export function endRunningFields(status: JobStatus): void {
    delete status.current;
    delete status.building;
    delete status.resting;
}

/** What one event of a running job does to the status the cog shows. */
export function applyJobEvent(status: JobStatus, e: JobEvent): void {
    if (e.kind === 'listed') {
        status.total = e.total;
        status.notes = e.notes;
        return;
    }
    if (e.kind === 'started') {
        status.building = [...(status.building ?? []), e.label];
        status.resting = false;
        return;
    }
    if (e.kind === 'resting') {
        /* the part that finished last is not what it is doing now (MAP-321) */
        status.resting = true;
        delete status.current;
        return;
    }
    /* only this asset: another one with the same label may still be building */
    const at = status.building?.indexOf(e.label) ?? -1;
    if (at >= 0) status.building?.splice(at, 1);
    status.done = e.done;
    status.current = e.label;
    if (e.kind === 'built') status.built++;
    else if (e.kind === 'upToDate') status.upToDate++;
    else {
        status.failed++;
        if (status.failures.length < MAX_FAILURES_SHOWN) {
            status.failures.push({ label: e.label, error: e.error });
        }
    }
}
