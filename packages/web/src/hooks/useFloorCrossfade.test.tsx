import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { renderHook } from '../testing/renderHook.js';
import { FADE_MS, HOLD_LIMIT_MS, useFloorCrossfade } from './useFloorCrossfade.js';

const VB: [number, number] = [1000, 800];
const SHARED: MapLayer['affine'] = [1, 0, 0, 0, 1, 0];
const spots: MapLayer['landmarks'] = [
    { id: 'p', label: 'p', world: [100, 0, 100] },
    { id: 'q', label: 'q', world: [300, 0, 100] },
    { id: 'r', label: 'r', world: [200, 0, 400] },
];

const floor = (id: string, affine: MapLayer['affine'] = SHARED): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine,
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [...spots],
    /* b1 is the lowest floor, the rest are above it: stacked, as floors of a building are */
    yRange: id === 'b1' ? [0, 10] : [10, 20],
});

const TURNED: MapLayer['affine'] = [0, -1, 800, 1, 0, 0];
const SCALED: MapLayer['affine'] = [2, 0, -100, 0, 2, -50];

function setup(start: { layer: MapLayer; snapshot: string }, extra?: { enabled?: boolean }) {
    const calls = { switched: [] as string[], settled: [] as string[] };
    const now = {
        ...start,
        reducedMotion: false,
        enabled: extra?.enabled ?? true,
        place: 'temple' as unknown,
        ready: true,
    };
    const h = renderHook(() =>
        useFloorCrossfade({
            layer: now.layer,
            snapshot: now.snapshot,
            viewBox: VB,
            enabled: now.enabled,
            reducedMotion: now.reducedMotion,
            place: now.place,
            ready: now.ready,
            onSwitch: (from, to, t) => calls.switched.push(`${from.id}>${to.id}:${t.kind}`),
            onSettled: to => calls.settled.push(to.id),
        }),
    );
    const go = (layer: MapLayer, snapshot: string) => {
        now.layer = layer;
        now.snapshot = snapshot;
        h.rerender();
    };
    return { h, now, calls, go };
}

describe('useFloorCrossfade', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('MAP-335: nothing fades before a floor is changed', () => {
        const { h } = setup({ layer: floor('b1'), snapshot: 'b1 drawn' });
        expect(h.result.current.outgoing).toBeNull();
    });

    it('MAP-335: the floor left is held, as it was drawn, while it fades out, then let go', () => {
        const { h, go } = setup({ layer: floor('b1'), snapshot: 'b1 drawn' });
        go(floor('f1'), 'f1 drawn');
        expect(h.result.current.outgoing?.layer.id).toBe('b1');
        expect(h.result.current.outgoing?.snapshot).toBe('b1 drawn');
        act(() => {
            vi.advanceTimersByTime(FADE_MS - 1);
        });
        expect(h.result.current.outgoing).not.toBeNull();
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(h.result.current.outgoing).toBeNull();
    });

    it('MAP-335: the drawing held is the last one drawn of that floor, not its first', () => {
        const { h, go } = setup({ layer: floor('b1'), snapshot: 'b1 loading' });
        go(floor('b1'), 'b1 loaded');
        go(floor('f1'), 'f1 drawn');
        expect(h.result.current.outgoing?.snapshot).toBe('b1 loaded');
    });

    it('MAP-335: a floor tapped again mid-fade holds the floor just left, not the one before', () => {
        const { h, go } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1'), 'f1');
        act(() => {
            vi.advanceTimersByTime(FADE_MS / 2);
        });
        go(floor('f2'), 'f2');
        expect(h.result.current.outgoing?.layer.id).toBe('f1');
        act(() => {
            vi.advanceTimersByTime(FADE_MS - 1);
        });
        expect(h.result.current.outgoing).not.toBeNull();
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(h.result.current.outgoing).toBeNull();
    });

    it('MAP-333: floors in one frame are switched with no placing of the old drawing', () => {
        const { h, go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1'), 'f1');
        expect(calls.switched).toEqual(['b1>f1:same']);
        expect(h.result.current.outgoing?.transform).toBeNull();
    });

    it('MAP-334: floors at another scale have the old drawing placed on the new frame', () => {
        const { h, go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1', SCALED), 'f1');
        expect(calls.switched).toEqual(['b1>f1:marry']);
        expect(h.result.current.outgoing?.transform).toContain('matrix(2, 0, 0, 2, 0, 0)');
    });

    it('MAP-336: floors that do not marry change at once, as before', () => {
        const { h, go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1', TURNED), 'f1');
        expect(h.result.current.outgoing).toBeNull();
        expect(calls.switched).toEqual([]);
        expect(calls.settled).toEqual([]);
    });

    it('MAP-339: switched off (tilted), a change is as before', () => {
        const { h, go, calls, now } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.enabled = false;
        go(floor('f1'), 'f1');
        expect(h.result.current.outgoing).toBeNull();
        expect(calls.switched).toEqual([]);
    });

    it('MAP-337: the view is checked against the new floor only after the fade', () => {
        const { go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1'), 'f1');
        expect(calls.switched).toEqual(['b1>f1:same']);
        expect(calls.settled).toEqual([]);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(calls.settled).toEqual(['f1']);
    });

    it('MAP-337: a floor left again mid-fade is never settled on', () => {
        const { go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1'), 'f1');
        go(floor('f2'), 'f2');
        act(() => {
            vi.advanceTimersByTime(FADE_MS * 3);
        });
        expect(calls.settled).toEqual(['f2']);
    });

    it('MAP-338: with reduce motion nothing fades, the place is kept, and the check is at once', () => {
        const { h, go, calls, now } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.reducedMotion = true;
        go(floor('f1', SCALED), 'f1');
        expect(h.result.current.outgoing).toBeNull();
        expect(calls.switched).toEqual(['b1>f1:marry']);
        expect(calls.settled).toEqual(['f1']);
    });

    it('MAP-335: no timer outlives the map', () => {
        const { h, go, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        go(floor('f1'), 'f1');
        h.unmount();
        act(() => {
            vi.advanceTimersByTime(FADE_MS * 2);
        });
        expect(calls.settled).toEqual([]);
    });

    it('MAP-336: a change to a floor of another place is never faded, or kept in place', () => {
        const { h, go, now, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.place = 'town';
        go(floor('f1'), 'f1');
        expect(h.result.current.outgoing).toBeNull();
        expect(calls.switched).toEqual([]);
    });

    it('MAP-437: the old floor is held at full strength until the new picture is ready, then fades', () => {
        const { h, go, now } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.ready = false;
        go(floor('f1'), 'f1');
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS - 1);
        });
        expect(h.result.current.outgoing?.layer.id).toBe('b1');
        expect(h.result.current.fading).toBe(false);
        now.ready = true;
        h.rerender();
        expect(h.result.current.fading).toBe(true);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(h.result.current.outgoing).toBeNull();
    });

    it('MAP-437: a picture that never comes is waited for only up to the limit', () => {
        const { h, go, now, calls } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.ready = false;
        go(floor('f1'), 'f1');
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS);
        });
        expect(h.result.current.fading).toBe(true);
        expect(calls.settled).toEqual([]);
        act(() => {
            vi.advanceTimersByTime(FADE_MS);
        });
        expect(h.result.current.outgoing).toBeNull();
        expect(calls.settled).toEqual(['f1']);
    });

    it('MAP-467: a second tap while the first is awaited holds the last drawn, not fading', () => {
        const { h, go, now } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.ready = false;
        go(floor('f1'), 'f1');
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS / 2);
        });
        go(floor('f2'), 'f2');
        /* f1 was never drawn: b1 is the one held */
        expect(h.result.current.outgoing?.layer.id).toBe('b1');
        expect(h.result.current.fading).toBe(false);
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS - 1);
        });
        expect(h.result.current.fading).toBe(false);
    });

    it('MAP-467: back to the floor that is held, while the other is awaited, holds nothing', () => {
        const { h, go, now } = setup({ layer: floor('b1'), snapshot: 'b1' });
        now.ready = false;
        go(floor('f1'), 'f1');
        expect(h.result.current.outgoing?.layer.id).toBe('b1');
        go(floor('b1'), 'b1');
        expect(h.result.current.outgoing).toBeNull();
        act(() => {
            vi.advanceTimersByTime(HOLD_LIMIT_MS + FADE_MS);
        });
        expect(h.result.current.outgoing).toBeNull();
    });
});
