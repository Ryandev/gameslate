import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useMapGestures, type GestureEnv } from './useMapGestures.js';

/* jsdom has TouchEvent but no Touch: a plain event carrying the touch lists the handlers read */
function fireTouch(
    el: HTMLElement,
    type: 'touchstart' | 'touchend',
    at: { x: number; y: number },
): void {
    const t = { identifier: 1, target: el, clientX: at.x, clientY: at.y };
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [t] });
    Object.defineProperty(e, 'changedTouches', { value: [t] });
    el.dispatchEvent(e);
}

function setup() {
    const stage = document.createElement('div');
    document.body.append(stage);
    const openNote = vi.fn<(x: number, y: number) => void>();
    const bareTap = vi.fn<(x: number, y: number) => void>();
    const env: GestureEnv = {
        stageElRef: { current: stage },
        camRef: { current: { zoom: 1, panX: 0, panY: 0, follow: false } },
        angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
        setAngles3d: () => undefined,
        applyCameraDom: () => undefined,
        syncHudState: () => undefined,
        clampPan: (_zoom, panX, panY) => ({ panX, panY }),
        gesturesEnabledRef: { current: false },
        hasMeshRef: { current: false },
        recomputeStageGeometryRef: { current: () => undefined },
        zoomAroundPointRef: { current: () => undefined },
        suppressTapUntilRef: { current: 0 },
        openNoteAtClientPosRef: { current: openNote },
        bareTapRef: { current: bareTap },
    };
    const hook = renderHook(() => useMapGestures(env));
    return { stage, openNote, bareTap, hook: Object.assign(hook, { env }) };
}

describe('useMapGestures long-press', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    const spot = { x: 120, y: 80 };

    it('MAP-18: opens a note while the finger is down, and a quick lift is not a tap', () => {
        const { stage, openNote, bareTap, hook } = setup();
        fireTouch(stage, 'touchstart', spot);
        vi.advanceTimersByTime(500);
        expect(openNote).toHaveBeenCalledExactlyOnceWith(spot.x, spot.y);
        fireTouch(stage, 'touchend', spot);
        expect(bareTap).not.toHaveBeenCalled();
        hook.unmount();
    });

    /*
     * The lift after a long press is the end of that press, however long the finger stayed down.
     * It used to count as a bare tap once the 650 ms tap suppression had lapsed, and a bare tap
     * closes the open popover: the note editor the press had just opened. ui:demo's long-press
     * check lifted late on a loaded runner and saw no editor (2026-12-14).
     */
    it('MAP-18: a long hold lifted well after the note opened is not a tap', () => {
        const { stage, openNote, bareTap, hook } = setup();
        fireTouch(stage, 'touchstart', spot);
        vi.advanceTimersByTime(3000);
        expect(openNote).toHaveBeenCalledOnce();
        fireTouch(stage, 'touchend', spot);
        expect(bareTap).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-18: a short press is a tap and opens no note', () => {
        const { stage, openNote, bareTap, hook } = setup();
        fireTouch(stage, 'touchstart', spot);
        vi.advanceTimersByTime(100);
        fireTouch(stage, 'touchend', spot);
        vi.advanceTimersByTime(1000);
        expect(openNote).not.toHaveBeenCalled();
        expect(bareTap).toHaveBeenCalledExactlyOnceWith(spot.x, spot.y);
        hook.unmount();
    });
});

describe('useMapGestures mouse drag', () => {
    afterEach(() => document.body.replaceChildren());

    function drag(start: HTMLElement, by: { x: number; y: number }): void {
        start.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }),
        );
        window.dispatchEvent(
            new MouseEvent('mousemove', {
                bubbles: true,
                clientX: 100 + by.x,
                clientY: 100 + by.y,
            }),
        );
        window.dispatchEvent(
            new MouseEvent('mouseup', { bubbles: true, clientX: 100 + by.x, clientY: 100 + by.y }),
        );
    }

    function zoomed() {
        const s = setup();
        s.stage.innerHTML =
            '<button class="map-landmark" id="pin"></button><button id="tool"></button>';
        return s;
    }

    it('MAP-42: a mouse drag that starts on a marker pans a zoomed map, and its click does not press the marker', () => {
        const { stage, hook } = zoomed();
        hook.env.camRef.current.zoom = 2;
        const pressed = vi.fn();
        stage.addEventListener('click', pressed);
        const pin = stage.querySelector<HTMLElement>('#pin');
        if (!pin) throw new Error('no pin');
        drag(pin, { x: 40, y: 30 });
        expect(hook.env.camRef.current.panX).toBe(40);
        expect(hook.env.camRef.current.panY).toBe(30);
        pin.click();
        expect(pressed).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-42: a press on a marker that does not move is still a press', () => {
        const { stage, hook } = zoomed();
        hook.env.camRef.current.zoom = 2;
        const pressed = vi.fn();
        stage.addEventListener('click', pressed);
        const pin = stage.querySelector<HTMLElement>('#pin');
        if (!pin) throw new Error('no pin');
        drag(pin, { x: 0, y: 0 });
        pin.click();
        expect(pressed).toHaveBeenCalledOnce();
        hook.unmount();
    });

    it('MAP-42: a press on a tool button (not a marker) does not drag the map', () => {
        const { stage, hook } = zoomed();
        hook.env.camRef.current.zoom = 2;
        const tool = stage.querySelector<HTMLElement>('#tool');
        if (!tool) throw new Error('no tool');
        drag(tool, { x: 40, y: 30 });
        expect(hook.env.camRef.current.panX).toBe(0);
        hook.unmount();
    });
});
