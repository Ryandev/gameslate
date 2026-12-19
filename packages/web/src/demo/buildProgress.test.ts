import { describe, expect, it } from 'vitest';
import { buildProgress, PROGRESS_CEILING, takingLonger, USUAL_BUILD_S } from './buildProgress.js';

describe('the map build estimate', () => {
    it('DEMO-29: rises, and stays below 1 however long it takes', () => {
        let last = -1;
        for (const s of [0, 5, 20, 60, 300, 100_000]) {
            const p = buildProgress(s);
            if (s > 0) expect(p).toBeGreaterThan(last);
            else expect(p).toBe(0);
            expect(p).toBeLessThan(1);
            last = p;
        }
        expect(buildProgress(0)).toBe(0);
    });

    it('DEMO-29: is about 90% at the usual time and close to its ceiling after a very long one', () => {
        expect(buildProgress(USUAL_BUILD_S)).toBeGreaterThan(0.85);
        expect(buildProgress(USUAL_BUILD_S)).toBeLessThan(0.95);
        expect(buildProgress(100_000)).toBeGreaterThan(PROGRESS_CEILING - 0.001);
        expect(buildProgress(100_000)).toBeLessThanOrEqual(PROGRESS_CEILING);
    });

    it('DEMO-29: says it is taking longer only past the usual time', () => {
        expect(takingLonger(USUAL_BUILD_S)).toBe(false);
        expect(takingLonger(USUAL_BUILD_S + 1)).toBe(true);
    });
});
