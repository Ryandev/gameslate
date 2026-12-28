import type { JobStatus } from '@gameslate/sdk';

const withoutStops = (text: string) => text.replace(/[.\s]+$/, '');

/** The failed parts told by reason, each once: a reason that stopped several parts says how many,
 * one that stopped a single part keeps its name (SETTINGS-671). */
export function failureLines(job: JobStatus): string[] {
    const byReason = new Map<string, string[]>();
    for (const { label, error } of job.failures) {
        const reason = withoutStops(error);
        byReason.set(reason, [...(byReason.get(reason) ?? []), label]);
    }
    /* the PC lists only the first parts that failed: the rest are counted on the last line */
    const unlisted = Math.max(0, job.failed - job.failures.length);
    const groups = [...byReason];
    return groups.map(([reason, labels], i) => {
        const notes = [
            labels.length > 1 ? `stopped ${labels.length} parts` : null,
            unlisted > 0 && i === groups.length - 1 ? `and ${unlisted} more` : null,
        ].filter(note => note !== null);
        const head = labels.length === 1 ? `${labels[0]}: ${reason}` : reason;
        return notes.length > 0 ? `${head} (${notes.join(', ')})` : head;
    });
}

/** Why a map build failed in one line (MAP-119): its own reason, else the first reason with how
 * many parts it stopped, else the count. No full stop at its end (SETTINGS-672). */
export function buildFailureWhy(job: JobStatus): string {
    if (job.error) return withoutStops(job.error);
    const [first] = failureLines(job);
    return first ?? `${job.failed} of ${job.total} parts failed`;
}

/** The reasons the one-line why doesn't hold: every one when the build has its own error, else the
 * ones after the first (SETTINGS-671). */
export function failuresBeyondWhy(job: JobStatus): string[] {
    const lines = failureLines(job);
    return job.error ? lines : lines.slice(1);
}

/** What a failed build says after its reason (MAP-119): that the maps shown are the earlier
 * build's, only where that holds: an earlier build left maps, and this one built none (a first
 * build has no earlier maps, and a part failed build shows some it made). */
export function failureAfterWhy(job: JobStatus): string {
    const earlierShown = job.earlierMaps === true && job.built === 0;
    return earlierShown ? '. The maps shown are from the earlier build.' : '.';
}
