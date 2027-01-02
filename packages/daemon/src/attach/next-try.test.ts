import type { ProblemRecord } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { nextTryOf } from './next-try.js';

const failed = (id: string, gameId: string): ProblemRecord => ({
    source: 'plugin',
    plugin: { id, version: '1.0.0', sdkApi: 5 },
    problem: { kind: 'over-time', gameId },
});
const source = (pluginId: string, gameId: string, retryInMs: number) => ({
    pluginId,
    gameId,
    switchedOff: () => ({ retryInMs }),
});

describe('REPORTS-61: when a stopped game is tried again', () => {
    const sources = [
        source('p', 'a', 1000.2),
        source('p', 'b', Infinity),
        source('q', 'a', 7),
        { pluginId: 'q', gameId: 'reading', switchedOff: () => null },
        { pluginId: 'q', gameId: 'plain' },
    ];
    it.each([
        ['the wait of its own plugin and game, a whole number of ms', failed('p', 'a'), 1001],
        ['none until the game is started again', failed('p', 'b'), null],
        ['the same game read by another plugin', failed('q', 'a'), 7],
        ['a failed read with no switch-off', failed('q', 'reading'), 0],
        ['a source that never switches off', failed('q', 'plain'), 0],
        ['a game no source here reads', failed('p', 'gone'), 0],
        ['a record not a plugin’s', { source: 'page', kind: 'uncaught-error' }, 0],
    ] as const)('%s', (_what, record, next) => {
        expect(nextTryOf(sources, record)).toBe(next);
    });
});
