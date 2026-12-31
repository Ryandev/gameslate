import { compareVersions, type InstalledInfo } from '@mabelguide/sdk';
import { knownEntry, type KnownEntry } from '../install/known-plugins.js';
import type { KeptList } from './read-list.js';

/*
 * What the verified list lets a plugin install or update to (PLUGINS-16, 17, 22). The core's own
 * index is the floor: with no list, an expired one or a list that failed a check, the answer is
 * the index's pin, and a list can never lower it.
 */

/** The entry an install of `id` may fetch now: the kept list's when it is verified, unexpired
 * and higher than the core's pin and than `installed` (PLUGINS-16), else the core's pin
 * (PLUGINS-17: a removed plugin installed again gets the version then published). */
export function offerFor(
    id: string,
    index: readonly KnownEntry[],
    kept: KeptList | null,
    when: { nowMs: number; installed?: string },
): KnownEntry | undefined {
    const { nowMs, installed } = when;
    const pin = knownEntry(id, index);
    if (pin === undefined || kept === null || nowMs > kept.expiresMs) return pin;
    const listed = kept.listed.find(l => l.entry.id === id)?.entry;
    if (listed === undefined || compareVersions(listed.version, pin.version) <= 0) return pin;
    if (installed !== undefined && compareVersions(listed.version, installed) <= 0) return pin;
    return listed;
}

/** What a newer verified version does at a check (PLUGINS-22). */
export type UpdateStep =
    | 'none'
    /** no new permission and the game isn't running: installed by itself */
    | 'install'
    /** no new permission: installed at the next check after the game stops */
    | 'wait-for-game'
    /** a new permission: only the player's yes installs it, game or not */
    | 'wait-for-yes'
    /** its `minSdk` is above this core's */
    | 'needs-newer-mabel';

export function updateStep(ahead: InstalledInfo['index'], gameRunning: boolean): UpdateStep {
    if (ahead === null) return 'none';
    if (ahead.blocked !== null) return 'needs-newer-mabel';
    if (ahead.wants.length > 0) return 'wait-for-yes';
    return gameRunning ? 'wait-for-game' : 'install';
}
