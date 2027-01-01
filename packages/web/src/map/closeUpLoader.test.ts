// @vitest-environment jsdom
import type { CloseUp } from '@mabelguide/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { CloseUpLoader, type CloseUpEnv, type CloseUpFrame } from './closeUpLoader.js';

/* a floor 1000 x 500 units; the screen shows 200 x 200 of it; one css pixel to a unit */
const view = { x: 300, y: 150, width: 200, height: 200 };
const cells: CloseUp['cells'] = {
    mid: { box: [350, 200, 100, 100], images: [{ id: 'mid-100', width: 100, height: 100 }] },
    held: { box: [360, 210, 80, 80], images: [{ id: 'held-100', width: 80, height: 80 }] },
};

interface Pending {
    image: HTMLImageElement;
    ok: () => void;
    fail: () => void;
}

/* a clock the test steps, timers it fires by hand, and pictures whose decode it settles */
function fakeEnv() {
    const asked: Pending[] = [];
    const timers = new Map<number, { at: number; run: () => void }>();
    const cancelled: number[] = [];
    let next = 1;
    const state = { now: 100_000 };
    const env: CloseUpEnv = {
        makeImage: () => {
            const image = document.createElement('img');
            Object.defineProperty(image, 'decode', {
                value: () =>
                    new Promise<void>((ok, fail) =>
                        asked.push({ image, ok, fail: () => fail(new Error('no')) }),
                    ),
            });
            return image;
        },
        urlOf: (id, tries) => `/maps/${id}.webp${tries ? `?again=${tries}` : ''}`,
        nowMs: () => state.now,
        later: (run, ms) => {
            const handle = next++;
            timers.set(handle, { at: state.now + ms, run });
            return handle;
        },
        cancel: handle => {
            cancelled.push(Number(handle));
            timers.delete(Number(handle));
        },
        fadeMs: 150,
    };
    const advance = (ms: number) => {
        state.now += ms;
        for (const [handle, t] of [...timers])
            if (t.at <= state.now) {
                timers.delete(handle);
                t.run();
            }
    };
    return { env, asked, timers, cancelled, advance };
}

const frameOf = (over: Partial<CloseUpFrame> = {}): CloseUpFrame => ({
    floorKey: 'f1',
    closeUp: { from: 2, cells },
    cellView: cell => (cell === 'held' ? 'masked' : 'shown'),
    zoom: 3,
    view,
    cssPixelsPerUnit: 1,
    devicePixelRatio: 1,
    zooming: false,
    mode: 'render',
    tilted: false,
    built: new Set(['mid-100', 'held-100']),
    ...over,
});

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

let loader: CloseUpLoader | null = null;
afterEach(() => loader?.dispose());

function start(over: Partial<CloseUpFrame> = {}) {
    const fake = fakeEnv();
    const changes: number[] = [];
    loader = new CloseUpLoader(fake.env, () => changes.push(fake.env.nowMs()));
    loader.update(frameOf(over));
    return { ...fake, changes, loader };
}

describe('MAP-614: the close picture is drawn once decoded, the flat one cut after a fade', () => {
    it('MAP-614: nothing is drawn while the picture decodes, and the flat one is not cut until it has faded in', async () => {
        const run = start();
        expect(run.loader.pictures()).toEqual([]);
        run.asked[0]?.ok();
        await settle();
        const [drawn] = run.loader.pictures();
        expect(drawn).toMatchObject({ cell: 'mid', imageId: 'mid-100', covering: false });
        run.advance(149);
        expect(run.loader.pictures()[0]?.covering).toBe(false);
        run.advance(1);
        expect(run.loader.pictures()[0]?.covering).toBe(true);
        /* told again when the fade ends, so the flat drawing is cut then */
        expect(run.changes.length).toBeGreaterThanOrEqual(2);
    });

    it('MAP-614: with reduced motion (no fade) the flat one is cut at once', async () => {
        const fake = fakeEnv();
        loader = new CloseUpLoader({ ...fake.env, fadeMs: 0 }, () => undefined);
        loader.update(frameOf());
        fake.asked[0]?.ok();
        await settle();
        expect(loader.pictures()[0]?.covering).toBe(true);
    });
});

describe('MAP-615: only what the plan names is asked for', () => {
    it('MAP-615: no image is made, and no address asked for, for a held-back cell or an unbuilt id', () => {
        const run = start({ built: new Set(['held-100']) });
        /* mid is not built, held is not shown */
        expect(run.asked).toEqual([]);
        run.loader.update(frameOf());
        expect(run.asked.map(a => a.image.getAttribute('src'))).toEqual(['/maps/mid-100.webp']);
    });

    it('MAP-615: a build that adds an id is drawn with no reload', async () => {
        const run = start({ built: new Set() });
        expect(run.asked).toEqual([]);
        run.loader.update(frameOf({ built: new Set(['mid-100']) }));
        run.asked[0]?.ok();
        await settle();
        expect(run.loader.pictures()).toHaveLength(1);
    });

    it('MAP-615: a cell that opens while the Map is up gets its picture then', () => {
        const run = start();
        expect(run.asked).toHaveLength(1);
        run.loader.update(frameOf({ cellView: () => 'shown' }));
        expect(run.asked.map(a => a.image.getAttribute('src'))).toEqual([
            '/maps/mid-100.webp',
            '/maps/held-100.webp',
        ]);
    });

    it('MAP-612: a zoom under way asks for nothing', () => {
        const run = start({ zooming: true });
        expect(run.asked).toEqual([]);
    });
});

describe('MAP-616: dropped pictures leave the page', () => {
    const drawnRun = async () => {
        const run = start();
        run.asked[0]?.ok();
        await settle();
        return run;
    };

    it('MAP-616: a zoom back out clears the src and lists nothing', async () => {
        const run = await drawnRun();
        const image = run.asked[0]?.image;
        run.loader.update(frameOf({ zoom: 1.5 }));
        expect(run.loader.pictures()).toEqual([]);
        /* it leaves the page after the commit that brings the flat drawing back, not before */
        expect(image?.hasAttribute('src')).toBe(true);
        run.loader.flush();
        expect(image?.hasAttribute('src')).toBe(false);
    });

    it('MAP-616: a change of floor, and of mode to Outline, drops all', async () => {
        const run = await drawnRun();
        run.loader.update(frameOf({ floorKey: 'f2', mode: 'outline' }));
        expect(run.loader.pictures()).toEqual([]);
        run.loader.flush();
        expect(run.asked[0]?.image.hasAttribute('src')).toBe(false);
    });

    it('MAP-616: a picture that decodes after it was dropped is never drawn', async () => {
        const run = start();
        run.loader.update(frameOf({ zoom: 1.5 }));
        run.asked[0]?.ok();
        await settle();
        expect(run.loader.pictures()).toEqual([]);
    });

    it('MAP-616: disposing drops all, cancels every timer and tells nobody after', async () => {
        const run = await drawnRun();
        run.loader.dispose();
        const told = run.changes.length;
        expect(run.timers.size).toBe(0);
        run.advance(60_000);
        expect(run.loader.pictures()).toEqual([]);
        expect(run.changes.length).toBe(told);
        expect(run.asked[0]?.image.hasAttribute('src')).toBe(false);
    });

    it('MAP-616: a failed try leaves no timer after dispose', async () => {
        const run = start();
        run.asked[0]?.fail();
        await settle();
        expect(run.timers.size).toBe(1);
        run.loader.dispose();
        expect(run.timers.size).toBe(0);
    });
});

describe('MAP-617: a picture that does not come is asked for again at the retry pace', () => {
    it('MAP-617: flat stays, the next ask comes after a second under its own address, then two', async () => {
        const run = start();
        run.asked[0]?.fail();
        await settle();
        expect(run.loader.pictures()).toEqual([]);
        run.advance(999);
        expect(run.asked).toHaveLength(1);
        run.advance(1);
        expect(run.asked).toHaveLength(2);
        expect(run.asked[1]?.image.getAttribute('src')).toBe('/maps/mid-100.webp?again=1');
        run.asked[1]?.fail();
        await settle();
        run.advance(1999);
        expect(run.asked).toHaveLength(2);
        run.advance(1);
        expect(run.asked).toHaveLength(3);
        expect(run.asked[2]?.image.getAttribute('src')).toBe('/maps/mid-100.webp?again=2');
    });

    it('MAP-617: a retry timer that fires 1 ms before the clock says it is due asks again when it is', async () => {
        const run = start();
        run.asked[0]?.fail();
        await settle();
        run.advance(999);
        const [handle, early] = [...run.timers][0] ?? [];
        run.timers.delete(Number(handle));
        early?.run();
        expect(run.asked).toHaveLength(1);
        expect(run.timers.size).toBe(1);
        run.advance(1);
        expect(run.asked).toHaveLength(2);
        expect(run.asked[1]?.image.getAttribute('src')).toBe('/maps/mid-100.webp?again=1');
    });
});
