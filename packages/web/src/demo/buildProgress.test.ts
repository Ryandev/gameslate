import { describe, expect, it } from 'vitest';
import { buildProgress, takingLonger, USUAL_BUILD_S } from './buildProgress.js';

describe('the map build estimate', () => {
    it('DEMO-29: rises, and stays below 1 however long it takes', () => {
        let last = -1;
        for (const s of [0, 5, 20, 60, 300, 100_000]) {
            const p = buildProgress(s);
            expect(p).toBeGreaterThanOrEqual(last);
            expect(p).toBeLessThan(1);
            last = p;
        }
        expect(buildProgress(0)).toBe(0);
    });

    it('DEMO-29: says it is taking longer only past the usual time', () => {
        expect(takingLonger(USUAL_BUILD_S)).toBe(false);
        expect(takingLonger(USUAL_BUILD_S + 1)).toBe(true);
    });
});
