import { describe, expect, it } from 'vitest';
import { pagesOnceAll } from '../tools/ui-check-reading-stopped.mjs';

/* REPORTS-25: "on every page" of the stopped line's check (tools/ui-check-reading-stopped.mjs), on
 * a stand-in page whose bar is read as each of `bars` in turn, the last for good */
function pageWith(bars: string[][]) {
    let read = 0;
    return {
        locator: () => ({
            evaluateAll: () => Promise.resolve(bars[Math.min(read++, bars.length - 1)] ?? []),
        }),
        waitForTimeout: () => Promise.resolve(),
    };
}

const ALL = ['map', 'inventory', 'missions', 'reference', 'chat', 'settings'];

describe('the pages the stopped line is checked on', () => {
    it('REPORTS-25: waits for the game and its pack, so Ref is never left out', async () => {
        const page = pageWith([['settings'], ALL.filter(id => id !== 'reference'), ALL]);
        expect(await pagesOnceAll(page, ALL, 30_000)).toEqual({ ids: ALL, all: true });
    });

    it('REPORTS-25: says so when a page never comes, or one nobody expects is there', async () => {
        const short = ALL.filter(id => id !== 'reference');
        expect(await pagesOnceAll(pageWith([short]), ALL, 5)).toEqual({ ids: short, all: false });
        const more = [...ALL, 'extra'];
        expect(await pagesOnceAll(pageWith([more]), ALL, 5)).toEqual({ ids: more, all: false });
    });
});
