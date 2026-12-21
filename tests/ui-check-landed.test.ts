import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs tool with no types
import { checkLanded } from '../tools/ui-check-reading-stopped.mjs';

/*
 * REPORTS-32: Details' landing is read until it lands, not once. The page is a fake whose rows
 * come from a script, and the clock is injected, so nothing here waits or depends on load.
 */
const landed = { aboutOpen: true, marked: true, focused: true, onScreen: true };
const off = { ...landed, onScreen: false };

function run(readings: object[]) {
    let at = 0;
    let reads = 0;
    let clock = 0;
    const failures: string[] = [];
    const page = {
        locator: () => ({ waitFor: () => Promise.resolve() }),
        evaluate: () => {
            reads += 1;
            return Promise.resolve(readings[Math.min(at++, readings.length - 1)]);
        },
    };
    const done = (checkLanded as (...a: unknown[]) => Promise<void>)(
        page,
        {
            game: 'g',
            at: 'x:',
            expect: (_g: string, ok: boolean, msg: string) => {
                if (!ok) failures.push(msg);
            },
        },
        {
            now: () => clock,
            sleep: (ms: number) => {
                clock += ms;
                return Promise.resolve();
            },
        },
    );
    return { done, failures, reads: () => reads };
}

describe('REPORTS-32: the Details check reads until the row lands', () => {
    it('passes a row that is off screen at first and scrolls into view a moment later', async () => {
        const r = run([off, off, off, landed]);
        await r.done;
        expect(r.failures).toEqual([]);
        expect(r.reads()).toBe(4);
    });

    it('fails a row that never lands, with the last reading, after the time it was given', async () => {
        const r = run([off]);
        await r.done;
        expect(r.failures).toEqual([expect.stringContaining('"onScreen":false')]);
        expect(r.failures[0]).toContain('within 5000 ms');
        expect(r.reads()).toBe(1 + 50);
    });

    it('fails About closed straight away as its own problem', async () => {
        const r = run([{ ...landed, aboutOpen: false }]);
        await r.done;
        expect(r.failures[0]).toContain("didn't open Settings");
    });
});
