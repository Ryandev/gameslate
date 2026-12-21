import type { JobStatus } from '@gameslate/sdk';
import type { JobEvent } from '../assets/job.js';

const MAX_FAILURES_SHOWN = 20;

/** What one event of a running job does to the status the cog shows. */
export function applyJobEvent(status: JobStatus, e: JobEvent): void {
    if (e.kind === 'listed') {
        status.total = e.total;
        status.notes = e.notes;
        return;
    }
    if (e.kind === 'started') {
        status.building = [...(status.building ?? []), e.label];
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
