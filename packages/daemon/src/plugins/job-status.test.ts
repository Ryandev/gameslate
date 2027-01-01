import type { JobStatus } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { startedStatus } from '../assets/job-spec.js';
import { applyJobEvent, LEFT_OUT_WORDS, sayLeftOut } from './job-status.js';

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

    it('ASSETS-75: a part put off is not being built, nor failed, and is named again when it is tried again', () => {
        const s = status();
        const part = { id: 'a', label: 'East Clock Town' };
        const last = { id: 'b', label: 'B', done: 1, total: 2, locations: [], entries: 0 };
        applyJobEvent(s, { kind: 'started', ...part });
        applyJobEvent(s, { kind: 'built', ...last });
        expect(s.current).toBe('B');
        applyJobEvent(s, { kind: 'putOff', ...part });
        expect(s.building).toEqual([]);
        expect([s.done, s.failed, s.failures, s.current]).toEqual([1, 0, [], undefined]);
        applyJobEvent(s, { kind: 'started', ...part });
        expect(s.building).toEqual(['East Clock Town']);
    });

    it('MAP-321: a failed part is counted as before, and a rest counts nothing', () => {
        const s = status();
        applyJobEvent(s, { kind: 'resting' });
        expect([s.built, s.upToDate, s.failed]).toEqual([0, 0, 0]);
        applyJobEvent(s, { kind: 'failed', id: 'a', label: 'A', error: 'x', done: 1, total: 2 });
        expect(s.failed).toBe(1);
        expect(s.failures).toEqual([{ label: 'A', error: 'x' }]);
    });

    it('FILES-43: files left out are said beside a real failure, and not after a build that went well or was cancelled', () => {
        const ended = (over: Partial<JobStatus>) => {
            const s = { ...status(), ...over };
            sayLeftOut(s, 'G');
            return s.error;
        };
        expect(ended({ state: 'failed', error: 'out of memory.' })).toBe(
            `out of memory. ${LEFT_OUT_WORDS}`,
        );
        expect(ended({ state: 'failed', error: "This isn't a G file." })).toBe(LEFT_OUT_WORDS);
        expect(ended({ state: 'done', built: 2, failed: 1 })).toBe(LEFT_OUT_WORDS);
        expect(ended({ state: 'done', built: 2 })).toBeUndefined();
        expect(ended({ state: 'cancelled', failed: 1 })).toBeUndefined();
    });
});
