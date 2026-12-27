import type { JobStatus } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { jobSummary, mapsStatus } from './PluginGameMaps.js';

const job = (over: Partial<JobStatus>): JobStatus => ({
    id: 1,
    gameId: 'doom',
    folder: '~/Steam/rerelease',
    state: 'running',
    total: 33,
    done: 5,
    built: 5,
    upToDate: 0,
    failed: 0,
    current: 'Doom II: MAP05',
    notes: [],
    failures: [],
    ...over,
});

describe('mapsStatus', () => {
    it('formats when the maps were built', () => {
        const maps = {
            state: 'built',
            at: '2026-12-06T14:02:00.000Z',
            code: { state: 'current' },
        } as const;
        expect(mapsStatus(maps, { locale: 'en-GB', timeZone: 'UTC' })).toBe(
            'Maps built 6 Dec 2026, 14:02',
        );
    });
});

describe('jobSummary', () => {
    it.each([
        [
            'nothing changed since the last build',
            { built: 0, upToDate: 33, failed: 0 },
            'Up to date',
        ],
        [
            'some rebuilt, some skipped',
            { built: 2, upToDate: 31, failed: 0 },
            'Done: 2 built, 31 up to date, 0 failed',
        ],
        ['a first build', { built: 32, upToDate: 0, failed: 1 }, 'Done: 32 built, 1 failed'],
    ])('%s', (_name, counts, expected) => {
        expect(jobSummary(job({ state: 'done', done: 33, ...counts }))).toBe(expected);
    });

    it('names what the builder threads are working on while it runs', () => {
        const running = { state: 'running', done: 3, total: 10, current: 'Done earlier' } as const;
        expect(jobSummary(job({ ...running, building: ['Forest Temple', 'Fire Temple'] }))).toBe(
            'Building 3 of 10: Forest Temple, Fire Temple',
        );
        expect(jobSummary(job({ ...running, building: [] }))).toBe(
            'Building 3 of 10: Done earlier',
        );
    });

    it('MAP-320, MAP-321: a gentle build reads "Building slowly while you play", names the part being built, and while it rests names none', () => {
        const slow = { state: 'running', done: 296, total: 388, gentle: true } as const;
        expect(jobSummary(job({ ...slow, building: ['East Clock Town'] }))).toBe(
            'Building slowly while you play: 296 of 388 · East Clock Town',
        );
        expect(jobSummary(job({ ...slow, resting: true }))).toBe(
            'Building slowly while you play: 296 of 388 · resting',
        );
        /* an old part's name does not show through a rest */
        expect(jobSummary(job({ ...slow, resting: true, current: 'East Clock Town' }))).toBe(
            'Building slowly while you play: 296 of 388 · resting',
        );
        expect(jobSummary(job({ ...slow, building: [], current: undefined }))).toBe(
            'Building slowly while you play: 296 of 388',
        );
    });

    it('never calls a cancelled job up to date', () => {
        expect(jobSummary(job({ state: 'cancelled', built: 0, upToDate: 3, failed: 0 }))).toBe(
            'Cancelled: 0 built, 3 up to date, 0 failed',
        );
    });
});
