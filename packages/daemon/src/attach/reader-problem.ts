import type { ProblemRecord, ReaderReason } from '@mabelguide/sdk';
import type { PluginMatch } from './process-match.js';

/* The record of a game a reader could not identify or read (REPORTS-19): a reason from the core's own
 * list and the console's id, never any text a plugin or the game chose. */

export type RecordProblem = ((record: ProblemRecord) => void) | undefined;

export function recordReader(
    onProblem: RecordProblem,
    reason: ReaderReason,
    consoleId: string | undefined,
): void {
    onProblem?.({
        source: 'reader',
        kind: 'game-not-identified',
        reason,
        ...(consoleId === undefined ? {} : { console: consoleId }),
    });
}

/* REPORTS-19: the reason is the branch that gave up, never the detail text */
export function recordUnread(onProblem: RecordProblem, match: PluginMatch | null): void {
    if (match === null) return recordReader(onProblem, 'no-plugin', undefined);
    const reason = match.unsupportedReason;
    if (reason === undefined || reason === 'checking') return;
    recordReader(onProblem, reason, match.platformId);
}
