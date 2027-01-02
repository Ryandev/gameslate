import { compareVersions } from '@mabelguide/sdk';
import type { UpdateState } from './update-state.js';

/* What the updater's record says of a build the launcher put back (docs/specs/updates.md, UPDATES-25, 26). */

/* the version that didn't start (UPDATES-25): the build the record staged, or else the newest
 * that ran here, above this one (it recorded itself, then stopped before it answered) */
export function versionPutBack(s: UpdateState, installed: string): string | null {
    const above = (v: string | null | undefined): v is string =>
        typeof v === 'string' && compareVersions(v, installed) > 0;
    if (above(s.staged?.version)) return s.staged.version;
    return above(s.newestRun) ? s.newestRun : null;
}

/* held, so no check stages it by itself; with no version to hold, nothing installs by itself */
export function recordPutBack(s: UpdateState, version: string | null): void {
    if (version === null) {
        console.error(
            "[updates] the launcher put the build before back, but the record names no newer version: updates are turned off so it doesn't install again",
        );
        s.on = false;
    } else s.holdThrough = newer(s.holdThrough, version);
    s.outcome = { kind: 'put-back', version };
}

export const newer = (a: string | null, b: string): string =>
    a !== null && compareVersions(a, b) >= 0 ? a : b;

/** That version, or a newer one, runs now (installed by hand): it is no longer said (UPDATES-26). */
export function forgetPassedPutBack(s: UpdateState, installed: string): void {
    const said = s.outcome;
    if (said.kind !== 'put-back' || said.version === null) return;
    if (compareVersions(said.version, installed) <= 0) s.outcome = { kind: 'not-checked' };
}

/** What no longer holds once the switch is on again: "Updates were turned off", and a version found while
 * it was off, which the next check installs by itself. With the switch on, "available" is said only of a
 * version held back. */
export function saysSwitchWasOff({ outcome, holdThrough }: UpdateState): boolean {
    if (outcome.kind === 'put-back') return outcome.version === null;
    if (outcome.kind !== 'available') return false;
    return holdThrough === null || compareVersions(outcome.version, holdThrough) > 0;
}
