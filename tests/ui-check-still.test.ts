import { describe, expect, it } from 'vitest';
import { untilStill } from '../tools/ui-check-still.mjs';

describe('waiting for a smooth scroll to arrive (SETTINGS-174)', () => {
    const clocked = () => {
        const clock = { t: 0 };
        return { clock, sleep: (ms: number) => Promise.resolve(void (clock.t += ms)) };
    };

    it('returns where it arrived, not where it was on its way, however long the scroll takes', async () => {
        const { clock, sleep } = clocked();
        const top = () => Math.min(0, -4000 + clock.t * 3);
        expect(await untilStill(top, { sleep })).toBe(0);
    });

    it('gives up at the limit and returns the last reading', async () => {
        const { clock, sleep } = clocked();
        const top = () => -clock.t;
        const last = await untilStill(top, { sleep, maxMs: 1000 });
        expect(last).toBe(-1000);
    });

    it('returns a reading that never moves after the steady time', async () => {
        const { clock, sleep } = clocked();
        await untilStill(() => 5, { sleep });
        expect(clock.t).toBe(300);
    });
});
