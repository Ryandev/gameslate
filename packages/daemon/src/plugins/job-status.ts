import type { JobStatus } from '@gameslate/sdk';
import type { JobEvent } from '../assets/job.js';

const MAX_FAILURES_SHOWN = 20;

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
