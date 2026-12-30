import type { JobStatus } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { buildingForOther } from './useMapsJob.js';

/* Which game's build this game waits on (MAP-578): only a running build of ANOTHER game, and only
 * for a game the PC lists with no maps built. */

const job = (gameId: string, state: JobStatus['state']): JobStatus => ({
    id: 1,
    gameId,
    folder: 'f',
    state,
    total: 10,
    done: 4,
    built: 4,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
});

const listing = (running: JobStatus | null, mmMaps: 'none' | 'built' = 'none') =>
    questionData(
        questionPlugin({
            games: [
                questionGame({ id: 'oot', title: 'Ocarina of Time' }),
                questionGame({
                    id: 'mm',
                    title: "Majora's Mask",
                    maps:
                        mmMaps === 'none'
                            ? { state: 'none' }
                            : {
                                  state: 'built',
                                  at: '2026-12-29T00:00:00Z',
                                  code: { state: 'current' },
                              },
                }),
            ],
        }),
        running ? { job: running } : {},
    );

describe('buildingForOther (MAP-578)', () => {
    it('MAP-578: names the other game while it builds, for a game with no maps', () => {
        expect(buildingForOther(listing(job('oot', 'running')), 'mm')).toBe('Ocarina of Time');
    });

    it('MAP-578: says nothing to a game that already has maps built', () => {
        expect(buildingForOther(listing(job('oot', 'running'), 'built'), 'mm')).toBeNull();
    });

    it('MAP-578: says nothing to a game the PC does not list', () => {
        expect(buildingForOther(listing(job('oot', 'running')), 'unknown-game')).toBeNull();
    });

    it('MAP-578: says nothing for a failed or finished build of the other game, or for this game’s own', () => {
        expect(buildingForOther(listing(job('oot', 'failed')), 'mm')).toBeNull();
        expect(buildingForOther(listing(job('oot', 'done')), 'mm')).toBeNull();
        expect(buildingForOther(listing(job('mm', 'running')), 'mm')).toBeNull();
    });

    it('MAP-578: says nothing while the list has not arrived or holds no job', () => {
        expect(buildingForOther(null, 'mm')).toBeNull();
        expect(buildingForOther(listing(null), 'mm')).toBeNull();
        expect(buildingForOther(listing(job('oot', 'running')), null)).toBeNull();
    });
});
