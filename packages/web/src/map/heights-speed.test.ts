import { describe, expect, it } from 'vitest';
import { isTimed, isTooSlow, newDrawSpeed } from './heights-speed.js';

const PIXELS = 1000;
/* what each draw says, while draws are timed */
const run = (times: number[], pixels = PIXELS, speed = newDrawSpeed()) =>
    times.map(ms => isTimed(speed, pixels) && isTooSlow(speed, pixels, ms));

const slow = (n: number) => Array<number>(n).fill(90);

describe('MAP-92: a device too slow to shade the ground', () => {
    it('is one that draws twelve times over 50 ms and never faster', () => {
        expect(run(slow(12)).lastIndexOf(false)).toBe(10);
        expect(run(slow(12)).at(-1)).toBe(true);
    });

    it('is not one that is slow only while the page starts, nor one busy later', () => {
        expect(run([...slow(11), 50, ...slow(30)])).not.toContain(true);
    });

    it('is no longer timed once a draw was fast, till the canvas is much bigger', () => {
        const speed = newDrawSpeed();
        run([10], PIXELS, speed);
        expect(isTimed(speed, PIXELS)).toBe(false);
        expect(isTimed(speed, PIXELS * 1.2)).toBe(false);
        expect(isTimed(speed, PIXELS * 4)).toBe(true);
        expect(run(slow(12), PIXELS * 4, speed).at(-1)).toBe(true);
    });
});
