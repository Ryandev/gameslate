import createDebug from 'debug';
import type { UpdateStatus } from '@mabelguide/sdk';
import { isDiskError } from './disk-error.js';
import { UpdateUnreachable } from './release-fetch.js';
import { UpdateRefused } from './signed-files.js';

const log = createDebug('mabel:updates');

/** A failed check's outcome: a refusal, the network, the disk, or anything else (in the window). */
export function outcomeOf(e: unknown): UpdateStatus {
    if (e instanceof UpdateRefused) return { kind: 'refused', reason: e.reason };
    if (e instanceof UpdateUnreachable) {
        log('update check: %s', e.message);
        return { kind: 'failed', reason: 'unreachable' };
    }
    console.error('[updates] the check failed:', e);
    return { kind: 'failed', reason: isDiskError(e) ? 'disk' : 'internal' };
}
