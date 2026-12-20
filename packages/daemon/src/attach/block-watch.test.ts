import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { watchBlocks } from './block-watch.js';

const src = (gameId: string) => ({ gameId }) as PinnedSource;

describe('watchBlocks', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('SETTINGS-73: applies a block made by hand within a second, once, and stops when asked', () => {
        let blocked: PinnedSource[] = [];
        const control = {
            liveSources: () => (blocked.length ? [] : [src('g')]),
            blockedSources: () => blocked,
        };
        const seen: string[][][] = [];
        const stop = watchBlocks(control, (l, b) =>
            seen.push([l.map(s => s.gameId), b.map(s => s.gameId)]),
        );
        expect(seen).toEqual([[['g'], []]]);
        vi.advanceTimersByTime(3000);
        expect(seen).toHaveLength(1);
        blocked = [src('g')];
        vi.advanceTimersByTime(1000);
        vi.advanceTimersByTime(3000);
        expect(seen).toEqual([
            [['g'], []],
            [[], ['g']],
        ]);
        stop();
        blocked = [];
        vi.advanceTimersByTime(3000);
        expect(seen).toHaveLength(2);
    });
});
