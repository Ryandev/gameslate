import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    GroundStandIn,
    STAND_IN_MAX_LAYER_PIXELS,
    STAND_IN_QUIET_MS,
    groundDrawn,
    standInLayoutZoom,
    initialStandIn,
    standInShown,
    standInStep,
    type StandInEnv,
} from './groundStandIn.js';
import { MapCamera } from './useMapCamera.js';

afterEach(() => vi.useRealTimers());

describe('the ground while a zoom is under way: which picture is shown (MAP-564, 565)', () => {
    it('MAP-564: the stand-in is shown from the first zoom until the sharp picture is drawn at the new one', () => {
        let s = initialStandIn(1);
        expect(standInShown(s)).toBe(false);
        s = standInStep(s, { kind: 'zoom', zoom: 2 });
        s = standInStep(s, { kind: 'zoom', zoom: 3 });
        expect(standInShown(s)).toBe(true);
        expect(s.settled).toBe(1);
        expect(s.live).toBe(3);
        s = standInStep(s, { kind: 'sharp', zoom: 3 });
        expect(standInShown(s)).toBe(false);
        expect(s.settled).toBe(3);
    });

    it('MAP-565: a sharp picture for a zoom the pinch has left changes nothing: the stand-in stays', () => {
        let s = standInStep(initialStandIn(1), { kind: 'zoom', zoom: 2 });
        s = standInStep(s, { kind: 'zoom', zoom: 4 });
        const after = standInStep(s, { kind: 'sharp', zoom: 2 });
        expect(after).toEqual(s);
        expect(standInShown(after)).toBe(true);
    });
});

/* the viewport's style and class, as the DOM keeps them */
function target() {
    const vars = new Map<string, string>();
    const classes = new Set<string>();
    return {
        vars,
        classes,
        style: { setProperty: (k: string, v: string) => void vars.set(k, v) },
        classList: {
            toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
        },
    };
}

describe('GroundStandIn', () => {
    function rig() {
        const timers: Array<() => void> = [];
        const sharp: Array<() => void> = [];
        const env: StandInEnv = {
            sharp: () => new Promise<void>(resolve => sharp.push(resolve)),
            size: () => ({ vpW: 400, vpH: 300 }),
            later: run => timers.push(run) - 1,
            cancel: handle => void (timers[Number(handle)] = () => undefined),
        };
        return { stand: new GroundStandIn(env), vp: target(), timers, sharp };
    }

    it('MAP-564: the layout size is set before any zoom and never changes in one: only the stretch moves', () => {
        const { stand, vp } = rig();
        stand.note(vp, 1);
        expect(vp.classes.has('is-zooming')).toBe(false);
        const laid = [vp.vars.get('--standin-w'), vp.vars.get('--standin-h')];
        expect(laid).toEqual(['800.0px', '600.0px']);
        expect(vp.vars.get('--standin-k')).toBe('0.5000');
        for (const z of [1.5, 2.5, 4, 6]) {
            stand.note(vp, z);
            expect([vp.vars.get('--standin-w'), vp.vars.get('--standin-h')]).toEqual(laid);
            expect(vp.vars.get('--standin-k')).toBe((z / 2).toFixed(4));
            expect(vp.classes.has('is-zooming')).toBe(true);
        }
    });

    it('MAP-565: it stays seen through the whole pinch and until the sharp one is decoded, then goes once', async () => {
        const { stand, vp, timers, sharp } = rig();
        for (const z of [1.2, 1.8, 2.6, 4]) stand.note(vp, z);
        /* each frame cancels the last wait: only the last quiet moment runs */
        for (const run of timers) run();
        expect(vp.classes.has('is-zooming')).toBe(true);
        expect(sharp).toHaveLength(1);
        sharp[0]?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(vp.classes.has('is-zooming')).toBe(false);
        /* the next zoom stretches the picture just drawn, not the first one */
        stand.note(vp, 5);
        expect(vp.vars.get('--standin-w')).toBe('800.0px');
        expect(vp.vars.get('--standin-k')).toBe('2.5000');
    });

    it('MAP-565: a pinch that goes on while the sharp one is decoding keeps the stand-in', async () => {
        const { stand, vp, timers, sharp } = rig();
        stand.note(vp, 2);
        timers[0]?.();
        stand.note(vp, 3);
        sharp[0]?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(vp.classes.has('is-zooming')).toBe(true);
    });
});

describe('what the stand-in costs (MAP-569)', () => {
    const map = { vpW: 1180, vpH: 820 };

    it('MAP-569: it is laid out at 2x the whole map where the budget allows, whatever the camera', () => {
        expect(standInLayoutZoom(map, 1)).toBe(2);
        expect(STAND_IN_MAX_LAYER_PIXELS).toBe(25_000_000);
        /* a 390 px phone at 3x: the whole map is about 1.3 million device pixels (the lead's figure) */
        expect(standInLayoutZoom({ vpW: 390, vpH: 340 }, 3)).toBe(2);
    });

    it('MAP-569: where 2x passes the budget it is laid out at the whole map (zoom 1)', () => {
        /* an iPad at 3x pixels: 2x is 35 million, the whole map 8.7 million */
        expect(standInLayoutZoom(map, 3)).toBe(1);
        expect(1180 * 820 * 9).toBeLessThanOrEqual(STAND_IN_MAX_LAYER_PIXELS);
    });

    it('MAP-569: no stand-in at all when even the whole map passes the budget', () => {
        expect(standInLayoutZoom(map, 6)).toBe(0);
    });

    it('MAP-569: the controller sets no size for no stand-in, and never changes it with the zoom', () => {
        const vp = target();
        const stand = new GroundStandIn({
            sharp: () => Promise.resolve(),
            size: () => map,
            pixelRatio: () => 6,
            later: () => 0,
            cancel: () => undefined,
        });
        stand.note(vp, 1);
        stand.note(vp, 5);
        expect(vp.vars.size).toBe(0);
        expect(vp.classes.has('is-zooming')).toBe(false);
    });
});

describe('waiting for the real picture (MAP-566)', () => {
    it('MAP-566: waits for the real <img> and an SVG <image> but never the stand-in', async () => {
        vi.useFakeTimers();
        const vp = document.createElement('div');
        vp.innerHTML =
            '<div class="map-ground"><img src="a.png" class="map-img"><div class="map-standin"><img src="b.png" class="map-img"></div></div>' +
            '<div class="map-ground"><svg><image href="c.png"/></svg><div class="map-standin"><svg><image href="d.png"/></svg></div></div>';
        const asked: string[] = [];
        const decode = function (this: HTMLImageElement) {
            asked.push(this.getAttribute('src') ?? '');
            return Promise.resolve();
        };
        vi.stubGlobal('Image', class extends window.Image {});
        HTMLImageElement.prototype.decode = decode;
        const done = groundDrawn(vp);
        await vi.advanceTimersByTimeAsync(100);
        await done;
        expect(asked.sort()).toEqual(['a.png', 'c.png']);
        vi.unstubAllGlobals();
    });
});

describe('a panel that goes (MAP-564)', () => {
    it('MAP-564: the quiet moment is cancelled, and a picture drawn after changes nothing', async () => {
        const timers: Array<() => void> = [];
        let cancelled = 0;
        const sharp: Array<() => void> = [];
        const stand = new GroundStandIn({
            sharp: () => new Promise<void>(r => sharp.push(r)),
            size: () => ({ vpW: 400, vpH: 300 }),
            later: run => timers.push(run) - 1,
            cancel: () => void (cancelled += 1),
        });
        const vp = target();
        stand.note(vp, 2);
        stand.dispose();
        expect(cancelled).toBe(1);
        stand.start();
        stand.note(vp, 3);
        timers[1]?.();
        stand.dispose();
        sharp[0]?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(vp.classes.has('is-zooming')).toBe(true);
    });
});

describe('the camera keeps the stand-in on the viewport (MAP-564)', () => {
    it('MAP-564, MAP-566: a zoom puts the stand-in on the real viewport element, without re-rendering, and the sharp picture takes it away after the quiet moment', async () => {
        vi.useFakeTimers();
        const stage = {
            clientWidth: 400,
            clientHeight: 300,
            querySelector: () => null,
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
        };
        const vp = document.createElement('div');
        const c = new MapCamera(
            { current: stage as unknown as HTMLDivElement },
            { current: vp },
            () => undefined,
        );
        c.vbW = 400;
        c.vbH = 300;
        c.zoomAroundPoint(3, 200, 150);
        expect(vp.classList.contains('is-zooming')).toBe(true);
        expect(vp.style.getPropertyValue('--standin-k')).toBe('1.5000');
        /* three times the whole map, which is 368 px wide in its room on this stage (MAP-583) */
        expect(vp.style.width).toBe('1104px');
        await vi.advanceTimersByTimeAsync(STAND_IN_QUIET_MS + 100);
        expect(vp.classList.contains('is-zooming')).toBe(false);
    });
});
