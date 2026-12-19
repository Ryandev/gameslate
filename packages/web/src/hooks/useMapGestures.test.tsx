import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { DRAG_PX } from './stageTargets.js';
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

    const move = (x: number, y: number) =>
        window.dispatchEvent(
            new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }),
        );

    function press(start: HTMLElement, by?: { x: number; y: number }): void {
        start.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }),
        );
        if (by) move(100 + by.x, 100 + by.y);
    }
    const release = () => window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    function zoomed(follow = false) {
        const s = setup();
        s.stage.innerHTML =
            '<button class="map-landmark" id="pin"></button><button id="tool"></button><div id="bare"></div>';
        s.hook.env.camRef.current.zoom = 2;
        s.hook.env.camRef.current.follow = follow;
        const pressed = vi.fn();
        s.stage.addEventListener('click', pressed);
        const get = (id: string) => {
            const el = s.stage.querySelector<HTMLElement>(`#${id}`);
            if (!el) throw new Error(`no ${id}`);
            return el;
        };
        return {
            ...s,
            pressed,
            pin: get('pin'),
            tool: get('tool'),
            bare: get('bare'),
            cam: s.hook.env.camRef.current,
        };
    }

    it('MAP-42: a mouse drag that starts on a marker pans a zoomed map, and its click does not press the marker', () => {
        const { hook, pin, pressed, cam } = zoomed();
        press(pin, { x: 40, y: 30 });
        expect([cam.panX, cam.panY]).toEqual([40, 30]);
        release();
        pin.click();
        expect(pressed).not.toHaveBeenCalled();
        hook.unmount();
    });

    it.each([[0], [DRAG_PX - 1], [DRAG_PX]])(
        'MAP-42: a press on a marker that moves %i px is still a press: the map stays and Follow stays on',
        by => {
            const { hook, pin, pressed, cam } = zoomed(true);
            press(pin, { x: by, y: 0 });
            release();
            pin.click();
            expect([cam.panX, cam.panY, cam.follow]).toEqual([0, 0, true]);
            expect(pressed).toHaveBeenCalledOnce();
            hook.unmount();
        },
    );

    it('MAP-42: one pixel past that it is a drag, and the pan counts from where the press began', () => {
        const { hook, pin, pressed, cam } = zoomed();
        press(pin, { x: DRAG_PX + 1, y: 0 });
        expect(cam.panX).toBe(DRAG_PX + 1);
        release();
        pin.click();
        expect(pressed).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-42: the stage says it is being dragged, with the grabbing hand, until the release', () => {
        const { hook, stage, pin } = zoomed();
        press(pin, { x: 40, y: 0 });
        expect(stage.classList.contains('is-dragging')).toBe(true);
        release();
        expect(stage.classList.contains('is-dragging')).toBe(false);
        hook.unmount();
    });

    it('MAP-42: a drag on the bare map still ends in its click (which closes an open card), as before', () => {
        const { hook, bare, pressed, cam } = zoomed();
        press(bare, { x: 40, y: 30 });
        release();
        bare.click();
        expect([cam.panX, cam.panY]).toEqual([40, 30]);
        expect(pressed).toHaveBeenCalledOnce();
        hook.unmount();
    });

    it('MAP-42: a drag from a marker lets go of the marker, so a later Space or Enter does not open it', () => {
        const { hook, pin } = zoomed();
        pin.focus();
        press(pin, { x: 40, y: 0 });
        expect(document.activeElement).not.toBe(pin);
        release();
        hook.unmount();
    });

    it('MAP-42: a press on a tool button (not a marker) does not drag the map', () => {
        const { hook, tool, cam } = zoomed();
        press(tool, { x: 40, y: 30 });
        expect(cam.panX).toBe(0);
        hook.unmount();
    });
});
