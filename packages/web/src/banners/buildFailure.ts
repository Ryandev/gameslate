import type { JobStatus } from '@mabelguide/sdk';

const withoutStops = (text: string) => text.replace(/[.\s]+$/, '');

/** A reason that ends in one of these already ends the sentence (SETTINGS-678). */
const ENDS_ITSELF = /[?!…]$/;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One line for the parts that stopped for one reason; an empty reason is told in plain words. */
function reasonLine(reason: string, labels: string[]): string {
    const [only] = labels;
    if (reason === '') {
        return only !== undefined && labels.length === 1
            ? `${only} could not be built`
            : `${labels.length} parts could not be built`;
    }
    if (only !== undefined && labels.length === 1) return `${only}: ${reason}`;
    return `${reason} (stopped ${labels.length} parts)`;
}

/** The failed parts told by reason, each once: a reason that stopped several parts says how many,
 * one that stopped a single part keeps its name (SETTINGS-677). Parts the PC did not list come
 * last, as a phrase tied to no reason: their reasons are unknown. */
export function failureLines(job: JobStatus): string[] {
    const byReason = new Map<string, string[]>();
    for (const { label, error } of job.failures) {
        const reason = withoutStops(error);
        byReason.set(reason, [...(byReason.get(reason) ?? []), label]);
    }
    const lines = [...byReason].map(([reason, labels]) => reasonLine(reason, labels));
    const unlisted = Math.max(0, job.failed - job.failures.length);
    if (lines.length > 0 && unlisted > 0) {
        lines.push(`and ${plural(unlisted, 'more part')} it did not list`);
    }
    return lines;
}

/** The build's own reason, once stripped: empty when it had none or said nothing. */
const ownReason = (job: JobStatus): string => withoutStops(job.error ?? '');

/** Why a map build failed in one line (MAP-119): its own reason, else the first reason with how
 * many parts it stopped, else the count. No full stop at its end: `failureAfterWhy` adds it. */
export function buildFailureWhy(job: JobStatus): string {
    const own = ownReason(job);
    if (own !== '') return own;
    const [first] = failureLines(job);
    return first ?? `${job.failed} of ${job.total} parts failed`;
}

/** The reasons the one-line why doesn't hold: every one when the build has its own reason, else
 * the ones after the first (SETTINGS-677). */
export function failuresBeyondWhy(job: JobStatus): string[] {
    const lines = failureLines(job);
    return ownReason(job) !== '' ? lines : lines.slice(1);
}

/** What a failed build says after its reason (MAP-119): exactly one full stop, unless the reason
 * ends in `?`, `!` or `…` (SETTINGS-678); then, only where it holds, that the maps shown are the
 * earlier build's: an earlier build left maps, and this one built none (a first build has no
 * earlier maps, and a part failed build shows some it made). */
export function failureAfterWhy(job: JobStatus): string {
    const stop = ENDS_ITSELF.test(buildFailureWhy(job)) ? '' : '.';
    const earlierShown = job.earlierMaps === true && job.built === 0;
    return earlierShown ? `${stop} The maps shown are from the earlier build.` : stop;
}
