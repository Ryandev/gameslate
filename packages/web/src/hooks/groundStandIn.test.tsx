import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    GroundStandIn,
    STAND_IN_QUIET_MS,
    initialStandIn,
    standInScale,
    standInShown,
    standInStep,
    type StandInEnv,
} from './groundStandIn.js';
import { MapCamera } from './useMapCamera.js';

afterEach(() => vi.useRealTimers());

describe('the ground while a zoom is under way: which picture is shown (MAP-564, 565)', () => {
    it('MAP-564: the picture drawn before the zoom is kept, stretched by the zoom, until the sharp one is drawn at the new one', () => {
        let s = initialStandIn(1);
        expect(standInShown(s)).toBe(false);
        s = standInStep(s, { kind: 'zoom', zoom: 2 });
        s = standInStep(s, { kind: 'zoom', zoom: 3 });
        expect(standInShown(s)).toBe(true);
        expect(s.settled).toBe(1);
        expect(standInScale(s)).toBe(3);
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

    it('MAP-564: shows the stand-in at the size last drawn, at the live stretch, from the first frame of a zoom', () => {
        const { stand, vp } = rig();
        stand.note(vp, 1);
        expect(vp.classes.has('is-zooming')).toBe(false);
        stand.note(vp, 2.5);
        expect(vp.classes.has('is-zooming')).toBe(true);
        expect(vp.vars.get('--standin-w')).toBe('400.0px');
        expect(vp.vars.get('--standin-h')).toBe('300.0px');
        expect(vp.vars.get('--standin-k')).toBe('2.5000');
    });

    it('MAP-565: it stays through the whole pinch and until the sharp one is decoded, then goes once', async () => {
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
        expect(vp.vars.get('--standin-w')).toBe('1600.0px');
        expect(vp.vars.get('--standin-k')).toBe('1.2500');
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
        expect(vp.style.getPropertyValue('--standin-k')).toBe('3.0000');
        expect(vp.style.width).toBe('1200px');
        await vi.advanceTimersByTimeAsync(STAND_IN_QUIET_MS + 100);
        expect(vp.classList.contains('is-zooming')).toBe(false);
    });
});
