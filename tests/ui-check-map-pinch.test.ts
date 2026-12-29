import { describe, expect, it } from 'vitest';
import {
    FLAT_SHARE,
    SIZES,
    asSeenInPage,
    flatShare,
    hideOverMap,
    sample,
    showOverMap,
    withOverMapHidden,
    judgePinch,
    mapPinchUnreached,
    pinchReached,
    type GroundSample,
} from '../tools/ui-check-map-pinch.mjs';

const at = (over: Partial<GroundSample> = {}): GroundSample => ({
    picture: true,
    zoom: 1,
    standIn: false,
    standPainted: true,
    standLayout: [800, 600],
    sharpDrawn: true,
    isolated: true,
    linesBeforePicture: false,
    flat: 0.3,
    ...over,
});
const frames = (n: number, over: Partial<GroundSample> = {}) =>
    Array.from({ length: n }, (_, i) => at({ zoom: 1 + i, standIn: true, ...over }));
const said = (samples: Parameters<typeof judgePinch>[1]) => {
    const out: string[] = [];
    judgePinch('x', samples, (ok, msg) => void (ok || out.push(msg)));
    return out;
};

describe('the ground in a pinch (MAP-564, 565, 566)', () => {
    it('passes a pinch with the stand-in on throughout, and the sharp picture after', () => {
        expect(said({ rest: at(), frames: frames(5), after: at({ zoom: 5 }) })).toEqual([]);
        expect(SIZES.map(s => s[0])).toEqual(['iPad', '360 px phone']);
    });

    it('MAP-564: fails a frame where the stage is one flat colour, though the picture was not', () => {
        const blank = frames(4);
        blank[2] = at({ zoom: 3, standIn: true, flat: 0.995 });
        expect(said({ rest: at(), frames: blank, after: at() }).join()).toMatch(/blank at step 3/);
        /* the real picture is 0.15 to 0.18 of one colour with what lies over the map hidden; labels
         * and buttons over a blank ground read 0.83 to 0.92, which 0.98 let through (MAP-564) */
        expect(FLAT_SHARE).toBeLessThanOrEqual(0.5);
        expect(FLAT_SHARE).toBeGreaterThan(0.2);
    });

    it('MAP-570: a stage flat before the pinch fails with its own message, and excuses no blank frame', () => {
        const out = said({
            rest: at({ flat: 0.99 }),
            frames: frames(3, { flat: 0.99 }),
            after: at({ flat: 0.99 }),
        });
        expect(out.join('\n')).toMatch(/flat before the pinch/);
        expect(out.join('\n')).toMatch(/blank at step 1/);
        expect(out.join('\n')).toMatch(/blank after/);
        expect(
            said({ rest: at({ flat: FLAT_SHARE }), frames: frames(2), after: at() }).join(),
        ).toMatch(/flat before the pinch/);
        expect(said({ rest: at({ flat: 0.45 }), frames: frames(2), after: at() })).toEqual([]);
    });

    it('MAP-565: fails a pinch with no stand-in, and one still there after', () => {
        expect(
            said({ rest: at(), frames: frames(3, { standIn: false }), after: at() }).join(),
        ).toMatch(/stand-in was missing/);
        expect(
            said({ rest: at(), frames: frames(3), after: at({ standIn: true }) }).join(),
        ).toMatch(/still on/);
    });

    it('MAP-565: a frame where the zoom had stopped at the camera’s limit may have no stand-in, one where it still changed may not', () => {
        const limit = [
            at({ zoom: 2, standIn: true }),
            at({ zoom: 6, standIn: true }),
            at({ zoom: 6, standIn: false }),
            at({ zoom: 6, standIn: false }),
        ];
        expect(said({ rest: at(), frames: limit, after: at() })).toEqual([]);
        const dropped = [at({ zoom: 2, standIn: true }), at({ zoom: 4, standIn: false })];
        expect(said({ rest: at(), frames: dropped, after: at() }).join()).toMatch(
            /stand-in was missing/,
        );
    });

    it('MAP-565: a sample that arrives after the Map took the pinch as over is judged by what the page saw (#905)', () => {
        /* the trips to a browser on another machine took longer than the Map's quiet moment */
        const late = frames(3, { standIn: false });
        const judged = (standIn: boolean) =>
            late.flatMap(f => asSeenInPage(f, { zoom: f.zoom, standIn }) ?? []);
        expect(said({ rest: at(), frames: judged(true), after: at() })).toEqual([]);
        expect(said({ rest: at(), frames: judged(false), after: at() }).join()).toMatch(
            /missing during the pinch/,
        );
        expect(asSeenInPage(null, { zoom: 1, standIn: true })).toBeNull();
    });

    it('MAP-566: fails a sharp picture that was not drawn, or a ground blank after', () => {
        expect(
            said({ rest: at(), frames: frames(3), after: at({ sharpDrawn: false }) }).join(),
        ).toMatch(/not drawn/);
        expect(said({ rest: at(), frames: frames(3), after: at({ flat: 1 }) }).join()).toMatch(
            /blank after/,
        );
    });

    it('MAP-564: fails a stand-in not painted before the pinch, or laid out at another size during it', () => {
        expect(
            said({ rest: at({ standPainted: false }), frames: frames(3), after: at() }).join(),
        ).toMatch(/not painted before/);
        const grown = frames(3);
        grown[1] = at({ zoom: 2, standIn: true, standLayout: [1600, 1200] });
        expect(said({ rest: at(), frames: grown, after: at() }).join()).toMatch(
            /layout size changed/,
        );
        expect(
            said({ rest: at(), frames: frames(3), after: at({ standLayout: [400, 300] }) }).join(),
        ).toMatch(/layout size changed/);
    });

    it('MAP-565: fails a pinch that never zoomed: nothing was measured', () => {
        expect(said({ rest: at(), frames: frames(3, { zoom: 1 }), after: at() }).join()).toMatch(
            /did not zoom/,
        );
    });

    it('MAP-568: fails a ground wrapper that is no stacking context, or lines placed before the picture', () => {
        const ok = { frames: frames(3), after: at() };
        expect(said({ ...ok, rest: at({ isolated: false }) }).join()).toMatch(/stacking context/);
        expect(said({ ...ok, rest: at({ linesBeforePicture: true }) }).join()).toMatch(
            /lines come before/,
        );
    });

    it('a Map with no picture under it has nothing to measure', () => {
        expect(said({ rest: at({ picture: false }), frames: [], after: at() })).toEqual([]);
    });
});

describe('a run that pinched no picture fails (MAP-570)', () => {
    const EVERYWHERE = ['chrome', 'webkit'].flatMap(engine =>
        SIZES.map(([size]) => `${engine}, ${size}`),
    );
    it('MAP-570: a full run in which no game reached a picture fails, for each engine and size', () => {
        expect(mapPinchUnreached(undefined, new Set())).toHaveLength(EVERYWHERE.length);
        expect(EVERYWHERE).toHaveLength(4);
    });

    it('MAP-570: one size missed in one engine fails, naming it, whatever the other sizes and engines reached', () => {
        for (const missed of EVERYWHERE)
            expect(
                mapPinchUnreached(undefined, new Set(EVERYWHERE.filter(w => w !== missed))),
            ).toEqual([expect.stringContaining(missed)]);
        expect(mapPinchUnreached(undefined, new Set(EVERYWHERE))).toEqual([]);
    });

    it('MAP-570: a run over some games only is excused', () => {
        expect(mapPinchUnreached('doom', new Set())).toEqual([]);
    });

    it('MAP-570: a pinch counts only with a picture there and frames that zoomed it', () => {
        expect(pinchReached(at(), frames(3))).toBe(true);
        expect(pinchReached(at({ picture: false }), frames(3))).toBe(false);
        expect(pinchReached(at(), frames(3, { zoom: 1 }))).toBe(false);
        expect(pinchReached(null, frames(3))).toBe(false);
    });
});

/* a page that answers the way the browser would: `evaluate` is given the page's own functions */
function fakePage(histogram: number[], calls: string[] = []) {
    return {
        calls,
        evaluate: (fn: unknown): Promise<unknown> => {
            if (fn === hideOverMap) calls.push('hide');
            else if (fn === showOverMap) calls.push('show');
            else calls.push('read');
            return Promise.resolve(fn === hideOverMap || fn === showOverMap ? null : histogram);
        },
        screenshot: () => Promise.resolve(Buffer.from('')),
    };
}

describe('MAP-564: the ground is judged with what lies over the map hidden', () => {
    it('a ground of one colour fails, and a real picture passes, in the share the check reads', async () => {
        /* 1000 pixels in all: a blank canvas is one colour; a picture has no colour above 18 % */
        const blank = await flatShare(fakePage([1000]), Buffer.from(''));
        const picture = await flatShare(
            fakePage([180, 150, 120, 100, 100, 90, 80, 70, 60, 50]),
            Buffer.from(''),
        );
        expect(blank).toBeGreaterThanOrEqual(FLAT_SHARE);
        expect(picture).toBeLessThan(FLAT_SHARE);
        const flatSample = at({ flat: blank, standIn: true });
        expect(
            said({ rest: at({ flat: picture }), frames: [flatSample], after: at() }).join(),
        ).toMatch(/blank at step 1/);
    });

    it('a blank ground under labels and buttons (0.83 to 0.92 of one colour) is still blank', () => {
        for (const share of [0.83, 0.92]) {
            expect(share).toBeGreaterThanOrEqual(FLAT_SHARE);
        }
    });

    it('hides the labels, buttons and pins for the sample, and puts them back after', async () => {
        const page = fakePage([1000]);
        const fakeGround = { clip: { x: 0, y: 0, width: 10, height: 10 }, zoom: 1 };
        const real = page.evaluate.bind(page);
        page.evaluate = (fn: unknown) =>
            typeof fn === 'function' && fn.name === 'readGround'
                ? (page.calls.push('ground'), Promise.resolve(fakeGround))
                : real(fn);
        await sample(page);
        expect(page.calls).toEqual(['hide', 'ground', 'read', 'show']);
    });

    it('MAP-570: puts them back when the screenshot throws', async () => {
        const calls: string[] = [];
        const page = {
            evaluate: (fn: unknown): Promise<unknown> => {
                if (fn === hideOverMap) calls.push('hide');
                else if (fn === showOverMap) calls.push('show');
                else return Promise.resolve({ clip: { x: 0, y: 0, width: 1, height: 1 }, zoom: 1 });
                return Promise.resolve(null);
            },
            screenshot: () => Promise.reject(new Error('screenshot failed')),
        };
        await expect(sample(page)).rejects.toThrow('screenshot failed');
        expect(calls).toEqual(['hide', 'show']);
    });

    it('MAP-570: withOverMapHidden restores after its work throws', async () => {
        const calls: string[] = [];
        const page = {
            evaluate: (fn: unknown) => {
                calls.push(fn === hideOverMap ? 'hide' : 'show');
                return Promise.resolve(null);
            },
        };
        await expect(
            withOverMapHidden(page, () => Promise.reject(new Error('boom'))),
        ).rejects.toThrow('boom');
        expect(calls).toEqual(['hide', 'show']);
    });
});
