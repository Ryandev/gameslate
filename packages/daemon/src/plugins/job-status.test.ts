import type { JobStatus } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { startedStatus } from '../assets/job-spec.js';
import { applyJobEvent } from './job-status.js';

describe('the status of a running job, event by event', () => {
    const status = (): JobStatus => startedStatus(1, 'g', 'f');

    it('MAP-321: while the build rests it names no part, and the next part to start ends the rest', () => {
        const s = status();
        applyJobEvent(s, { kind: 'listed', total: 388, notes: [] });
        applyJobEvent(s, { kind: 'started', id: 'a', label: 'East Clock Town' });
        applyJobEvent(s, {
            kind: 'built',
            id: 'a',
            label: 'East Clock Town',
            done: 296,
            total: 388,
            locations: [],
            entries: 0,
        });
        expect(s.current).toBe('East Clock Town');
        applyJobEvent(s, { kind: 'resting' });
        expect(s.resting).toBe(true);
        expect(s.current).toBeUndefined();
        expect(s.building ?? []).toEqual([]);
        applyJobEvent(s, { kind: 'started', id: 'b', label: 'West Clock Town' });
        expect(s.resting).toBe(false);
        expect(s.building).toEqual(['West Clock Town']);
    });

    it('MAP-321: a failed part is counted as before, and a rest counts nothing', () => {
        const s = status();
        applyJobEvent(s, { kind: 'resting' });
        expect([s.built, s.upToDate, s.failed]).toEqual([0, 0, 0]);
        applyJobEvent(s, { kind: 'failed', id: 'a', label: 'A', error: 'x', done: 1, total: 2 });
        expect(s.failed).toBe(1);
        expect(s.failures).toEqual([{ label: 'A', error: 'x' }]);
    });
});
