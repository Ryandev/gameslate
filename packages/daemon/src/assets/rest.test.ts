import { describe, expect, it } from 'vitest';
import { builderCount } from './builder-worker.js';
import { rest, restMs } from './job.js';

/* How a gentle build spares the game's frame rate (MAP-86) and ends its rests (MAP-102). */

describe('the rests of a gentle build', () => {
    it.each([
        { gentle: true, left: 3, took: 40, ms: 40 },
        { gentle: true, left: 1, took: 7, ms: 7 },
        { gentle: true, left: 0, took: 40, ms: 0 },
        { gentle: false, left: 3, took: 40, ms: 0 },
        { gentle: false, left: 0, took: 40, ms: 0 },
    ])('MAP-86, MAP-102: gentle $gentle, $left left, took $took: rests $ms ms', row => {
        expect(restMs(row.gentle, row.left, row.took)).toBe(row.ms);
    });

    it('MAP-86: a gentle build gets one builder thread, and an ordinary one is not held to it', () => {
        expect(builderCount(true)).toBe(1);
        expect(builderCount(false)).toBeGreaterThanOrEqual(1);
        expect(builderCount()).toBe(builderCount(false));
    });

    it('MAP-86: a rest lasts as long as asked when nothing cancels it', async () => {
        const began = performance.now();
        await rest(250, () => false);
        expect(performance.now() - began).toBeGreaterThanOrEqual(240);
    });

    it('MAP-102: a cancel ends a long rest within a slice, not after the part’s whole time', async () => {
        let cancelled = false;
        setTimeout(() => (cancelled = true), 50);
        const began = performance.now();
        await rest(60_000, () => cancelled);
        /* far under the minute; seconds of room for a loaded check */
        expect(performance.now() - began).toBeLessThan(10_000);
    });
});
