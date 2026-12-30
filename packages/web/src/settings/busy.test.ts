import type { JobStatus, PluginView } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { busyOf, busyWords, cogName } from './busy.js';

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
    id: 1,
    gameId: 'doom',
    folder: 'f',
    state: 'running',
    total: 68,
    done: 41,
    built: 41,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
    ...over,
});
const plugins = [
    { id: 'idtech1', name: 'idTech 1', games: [{ id: 'doom', title: 'Doom' }] },
] as unknown as PluginView[];

describe('what the PC is busy with, as the cog and Settings say it (NOTICE-01, 05, 07)', () => {
    it('MAP-53, NOTICE-05: a map build of any game is busy, however far on; nothing else says it is', () => {
        expect(busyOf(job(), plugins)).toMatchObject({ gameTitle: 'Doom', pluginId: 'idtech1' });
        expect(busyOf(job({ gameId: 'other' }), plugins)).toMatchObject({
            gameTitle: 'other',
            pluginId: null,
        });
        for (const state of ['failed', 'cancelled'] as const)
            expect(busyOf(job({ state }), plugins)).toBeNull();
        expect(busyOf(null, plugins)).toBeNull();
    });

    it('NOTICE-01: the bar is as full as the job is done, 100 for a finished one', () => {
        expect(busyOf(job(), plugins)?.fraction).toBeCloseTo(41 / 68);
        expect(busyOf(job({ state: 'done', done: 68 }), plugins)?.fraction).toBe(1);
    });

    it('NOTICE-04: until the parts are counted there is no fraction', () => {
        expect(busyOf(job({ total: 0, done: 0 }), plugins)?.fraction).toBeNull();
    });

    it('NOTICE-07: the row says what is built and, when gentle, that it goes slowly', () => {
        const b = busyOf(job(), plugins);
        expect(b && busyWords(b)).toEqual({ title: 'Building maps for Doom', detail: '41 of 68' });
        const slow = busyOf(job({ gentle: true }), plugins);
        expect(slow && busyWords(slow).detail).toBe('41 of 68, slowly while you play');
        const rest = busyOf(job({ gentle: true, resting: true }), plugins);
        expect(rest && busyWords(rest).detail).toBe('41 of 68, slowly while you play, resting');
        const none = busyOf(job({ total: 0, done: 0 }), plugins);
        expect(none && busyWords(none).detail).toBe('Getting the files ready');
    });

    it('NOTICE-10: the cog names busy beside how many wait', () => {
        expect(cogName(false, 0)).toBe('Settings');
        expect(cogName(false, 2)).toBe('Settings, 2 waiting on you');
        expect(cogName(true, 0)).toBe('Settings, busy');
        expect(cogName(true, 2)).toBe('Settings, busy, 2 waiting on you');
    });
});
