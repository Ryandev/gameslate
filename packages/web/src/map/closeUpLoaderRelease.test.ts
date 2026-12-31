// @vitest-environment jsdom
import type { CloseUp } from '@mabelguide/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { CloseUpLoader, type CloseUpEnv, type CloseUpFrame } from './closeUpLoader.js';

/* The loader's release order: a picture leaves the page only after the commit that gives its room
 * the flat drawing back (MAP-616), the fade's flag is the timer's (MAP-614), and a new floor does
 * not judge a late decode by the old one (MAP-611). */

const cells: CloseUp['cells'] = {
    mid: {
        box: [350, 200, 100, 100],
        images: [
            { id: 'mid-100', width: 100, height: 100 },
            { id: 'mid-200', width: 200, height: 200 },
        ],
    },
};
const BYTES: Record<string, number> = { 'mid-100': 40_000, 'mid-200': 160_000 };

const frameOf = (over: Partial<CloseUpFrame> = {}): CloseUpFrame => ({
    floorKey: 'f1',
    closeUp: { from: 2, cells },
    cellView: () => 'shown',
    zoom: 3,
    view: { x: 300, y: 150, width: 200, height: 200 },
    cssPixelsPerUnit: 1,
    devicePixelRatio: 1,
    zooming: false,
    mode: 'render',
    tilted: false,
    built: new Set(['mid-100', 'mid-200']),
    ...over,
});

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

let loader: CloseUpLoader | null = null;
afterEach(() => loader?.dispose());

/* the clock never moves; timers are fired by hand, as early as the test likes */
function setup(onChange: () => void) {
    const clock = { now: 100_000 };
    const asked: Array<{ image: HTMLImageElement; ok: () => void }> = [];
    const timers = new Set<() => void>();
    const env: CloseUpEnv = {
        makeImage: () => {
            const image = document.createElement('img');
            Object.defineProperty(image, 'decode', {
                value: () =>
                    new Promise<void>(ok => {
                        asked.push({ image, ok });
                    }),
            });
            return image;
        },
        urlOf: id => `/maps/${id}.webp`,
        nowMs: () => clock.now,
        later: run => {
            timers.add(run);
            return run;
        },
        cancel: () => undefined,
        fadeMs: 150,
    };
    loader = new CloseUpLoader(env, onChange);
    /* the fade has run its course: the clock is past it, then its timer fires */
    const fadeEnds = () => {
        clock.now += 150;
        [...timers].forEach(run => run());
    };
    return { asked, timers, loader, fadeEnds };
}

const idOf = (image: HTMLImageElement): string | undefined =>
    /\/maps\/(.*)\.webp/.exec(image.getAttribute('src') ?? '')?.[1];

/* what the page holds after React's last commit, looked at wherever the loader moves */
function watch(budgetBytes?: number) {
    const problems: string[] = [];
    const images = new Set<HTMLImageElement>();
    let committed: ReturnType<CloseUpLoader['pictures']> = [];
    const look = (when: string) => {
        for (const p of committed)
            if (p.covering && !p.image.hasAttribute('src'))
                problems.push(`${when}: ${p.cell} has neither its flat drawing nor its picture`);
        const held = [...images].reduce((n, i) => n + (BYTES[idOf(i) ?? ''] ?? 0), 0);
        if (budgetBytes !== undefined && held > budgetBytes)
            problems.push(`${when}: ${held} bytes held, over ${budgetBytes}`);
    };
    const run = setup(() => {
        for (const a of run.asked) images.add(a.image);
        look('when told');
    });
    return {
        ...run,
        problems,
        look,
        /* React renders from `pictures()`, then its layout effect calls `flush` */
        commit: () => {
            for (const a of run.asked) images.add(a.image);
            committed = run.loader.pictures();
            look('after the commit');
            run.loader.flush();
            for (const a of run.asked) images.add(a.image);
            look('after the flush');
        },
    };
}

describe("MAP-616: no frame has neither a room's flat drawing nor its picture", () => {
    it('MAP-616: a size swap keeps the old picture in the page until the commit that follows', async () => {
        const w = watch();
        w.loader.update(frameOf());
        w.asked[0]?.ok();
        await settle();
        w.commit();
        w.fadeEnds();
        w.commit();
        w.loader.update(frameOf({ cssPixelsPerUnit: 2 }));
        w.look('after the update');
        w.asked[1]?.ok();
        await settle();
        w.commit();
        expect(w.problems).toEqual([]);
        expect(w.loader.pictures().map(p => p.imageId)).toEqual(['mid-200']);
        expect(idOf(w.asked[0]?.image ?? document.createElement('img'))).toBeUndefined();
    });

    it('MAP-616: zooming back out keeps the picture until the flat drawing is back', async () => {
        const w = watch();
        w.loader.update(frameOf());
        w.asked[0]?.ok();
        await settle();
        w.commit();
        w.fadeEnds();
        w.commit();
        w.loader.update(frameOf({ zoom: 1.5 }));
        w.look('after the update');
        expect(w.loader.pictures()).toEqual([]);
        w.commit();
        expect(w.problems).toEqual([]);
        expect(w.asked[0]?.image.hasAttribute('src')).toBe(false);
    });

    it("MAP-616: a load that needs a leaving picture's memory waits for it to leave, and never passes the budget", async () => {
        const budget = 170_000;
        const w = watch(budget);
        w.loader.update(frameOf({ budgetBytes: budget }));
        w.asked[0]?.ok();
        await settle();
        w.commit();
        w.loader.update(frameOf({ cssPixelsPerUnit: 2, budgetBytes: budget }));
        w.look('after the update');
        expect(w.asked).toHaveLength(1);
        w.commit();
        expect(w.asked).toHaveLength(2);
        expect(idOf(w.asked[1]?.image ?? document.createElement('img'))).toBe('mid-200');
        w.asked[1]?.ok();
        await settle();
        w.commit();
        expect(w.problems).toEqual([]);
        expect(w.loader.pictures().map(p => p.imageId)).toEqual(['mid-200']);
    });

    it('MAP-616: disposing removes a picture still waiting to leave', async () => {
        const w = watch();
        w.loader.update(frameOf());
        w.asked[0]?.ok();
        await settle();
        w.commit();
        w.loader.update(frameOf({ zoom: 1.5 }));
        expect(w.asked[0]?.image.hasAttribute('src')).toBe(true);
        w.loader.dispose();
        expect(w.asked[0]?.image.hasAttribute('src')).toBe(false);
    });
});

describe('MAP-614: the flat drawing is cut when the fade timer fires, however early', () => {
    it('MAP-614: a timer the clock has not yet caught up with still leaves the picture covering', async () => {
        let told = 0;
        const w = setup(() => (told += 1));
        w.loader.update(frameOf());
        w.asked[0]?.ok();
        await settle();
        expect(w.loader.pictures()[0]?.covering).toBe(false);
        const before = told;
        w.timers.forEach(run => run());
        expect(w.loader.pictures()[0]?.covering).toBe(true);
        expect(told).toBeGreaterThan(before);
    });
});

describe('MAP-611: a picture decoding late for the floor left is not drawn', () => {
    it('MAP-611: once a new floor is announced, a decode of the old floor draws nothing', async () => {
        const w = setup(() => undefined);
        w.loader.update(frameOf());
        w.loader.floorChanged();
        w.asked[0]?.ok();
        await settle();
        expect(w.loader.pictures()).toEqual([]);
        w.loader.flush();
        expect(w.asked[0]?.image.hasAttribute('src')).toBe(false);
    });
});
