import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { DRAG_PX } from './stageTargets.js';
import {
    LONG_PRESS_MS,
    LONG_PRESS_SLOP_PX,
    useMapGestures,
    type GestureEnv,
} from './useMapGestures.js';

/* jsdom has TouchEvent but no Touch: a plain event carrying the touch lists the handlers read */
function fireTouch(
    el: HTMLElement,
    type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
    at: { x: number; y: number },
): Event {
    const t = { identifier: 1, target: el, clientX: at.x, clientY: at.y };
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', {
        value: type === 'touchend' || type === 'touchcancel' ? [] : [t],
    });
    Object.defineProperty(e, 'changedTouches', { value: [t] });
    el.dispatchEvent(e);
    return e;
}

/** Two fingers `spread` px apart, the second on `other`, whose event it is. */
function firePinch(
    first: HTMLElement,
    other: HTMLElement,
    type: 'touchstart' | 'touchmove',
    spread: number,
): Event {
    const at = (target: HTMLElement, clientX: number) => ({ target, clientX, clientY: 100 });
    const e = new Event(type, { bubbles: true, cancelable: true });
    const touches = [at(first, 100), at(other, 100 + spread)];
    Object.defineProperty(e, 'touches', { value: touches });
    Object.defineProperty(e, 'changedTouches', { value: [touches[1]] });
    other.dispatchEvent(e);
    return e;
}

/** The stage's children: a pin, a tool button and bare map. */
function parts(stage: HTMLElement) {
    stage.innerHTML =
        '<button class="map-landmark" id="pin"></button><button id="tool"></button><div id="bare"></div>';
    const pressed = vi.fn();
    stage.addEventListener('click', pressed);
    const get = (id: string) => {
        const el = stage.querySelector<HTMLElement>(`#${id}`);
        if (!el) throw new Error(`no ${id}`);
        return el;
    };
    return { pressed, pin: get('pin'), tool: get('tool'), bare: get('bare') };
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
        tookZoom: () => undefined,
        tookDrag: () => undefined,
        gesturesEnabledRef: { current: false },
        canTiltRef: { current: false },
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

    function zoomed(follow = false, zoom = 2) {
        const s = setup();
        s.hook.env.camRef.current.zoom = zoom;
        s.hook.env.camRef.current.follow = follow;
        return { ...s, ...parts(s.stage), cam: s.hook.env.camRef.current };
    }

    it.each(['pin', 'bare'] as const)(
        'MAP-583: at the opening zoom a mouse drag that starts on the %s moves the map',
        on => {
            const { hook, cam, ...s } = zoomed(false, 1);
            press(s[on], { x: 40, y: 30 });
            expect([cam.panX, cam.panY]).toEqual([40, 30]);
            release();
            hook.unmount();
        },
    );

    it('MAP-583: at the opening zoom a click on the bare map that shakes is still a click: nothing moves', () => {
        const { hook, bare, pressed, cam } = zoomed(true, 1);
        press(bare, { x: DRAG_PX, y: 0 });
        release();
        bare.click();
        expect([cam.panX, cam.panY, cam.follow]).toEqual([0, 0, true]);
        expect(pressed).toHaveBeenCalledOnce();
        hook.unmount();
    });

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

describe('useMapGestures one-finger drag', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    const from = { x: 100, y: 100 };
    const by = (x: number, y: number) => ({ x: from.x + x, y: from.y + y });
    function open(zoom = 1) {
        const s = setup();
        const cam = s.hook.env.camRef.current;
        Object.assign(cam, { zoom, follow: true });
        return { ...s, ...parts(s.stage), cam };
    }

    it.each([1, 2])(
        'MAP-583: at %ix a finger on the bare map drags it, counted from where it came down, and lets go of Follow',
        zoom => {
            const { hook, bare, cam, bareTap, openNote } = open(zoom);
            fireTouch(bare, 'touchstart', from);
            fireTouch(bare, 'touchmove', by(20, 5));
            fireTouch(bare, 'touchmove', by(60, -30));
            vi.advanceTimersByTime(LONG_PRESS_MS * 2);
            fireTouch(bare, 'touchend', by(60, -30));
            expect([cam.panX, cam.panY, cam.follow]).toEqual([60, -30, false]);
            expect(bareTap).not.toHaveBeenCalled();
            expect(openNote).not.toHaveBeenCalled();
            hook.unmount();
        },
    );

    it('MAP-583: a slow drag, a pixel or two at a time, is a drag and not a tap', () => {
        const { hook, bare, cam, bareTap } = open();
        fireTouch(bare, 'touchstart', from);
        for (let x = 2; x <= 40; x += 2) fireTouch(bare, 'touchmove', by(x, 0));
        fireTouch(bare, 'touchend', by(40, 0));
        expect(cam.panX).toBe(40);
        expect(bareTap).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-583: a tap whose finger wanders is still a tap: the map stays, and so does Follow', () => {
        const { hook, bare, cam, bareTap } = open();
        fireTouch(bare, 'touchstart', from);
        fireTouch(bare, 'touchmove', by(LONG_PRESS_SLOP_PX, 0));
        fireTouch(bare, 'touchend', by(LONG_PRESS_SLOP_PX, 0));
        expect([cam.panX, cam.panY, cam.follow]).toEqual([0, 0, true]);
        expect(bareTap).toHaveBeenCalledOnce();
        hook.unmount();
    });

    it('MAP-584: a finger that starts on a pin and moves drags the map, and does not press the pin', () => {
        const { hook, pin, cam, pressed } = open();
        fireTouch(pin, 'touchstart', from);
        const moved = fireTouch(pin, 'touchmove', by(50, 20));
        fireTouch(pin, 'touchend', by(50, 20));
        pin.click();
        expect([cam.panX, cam.panY]).toEqual([50, 20]);
        expect(moved.defaultPrevented).toBe(true);
        expect(pressed).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-584: a tap on a pin is the pin’s own, wandering or not: the browser still makes its click', () => {
        const { hook, pin, cam, pressed, bareTap, openNote } = open();
        const events = [
            fireTouch(pin, 'touchstart', from),
            fireTouch(pin, 'touchmove', by(0, LONG_PRESS_SLOP_PX)),
        ];
        vi.advanceTimersByTime(LONG_PRESS_MS * 2);
        fireTouch(pin, 'touchend', by(0, LONG_PRESS_SLOP_PX));
        pin.click();
        expect(events.map(e => e.defaultPrevented)).toEqual([false, false]);
        expect([cam.panX, cam.panY]).toEqual([0, 0]);
        expect(pressed).toHaveBeenCalledOnce();
        expect(bareTap).not.toHaveBeenCalled();
        expect(openNote).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('MAP-583: a finger on a tool button drags nothing', () => {
        const { hook, tool, cam } = open();
        fireTouch(tool, 'touchstart', from);
        fireTouch(tool, 'touchmove', by(50, 20));
        expect(cam.panX).toBe(0);
        hook.unmount();
    });

    it.each(['bare', 'pin'] as const)(
        'MAP-583: a touch the system takes back (from the %s) leaves nothing for the next one',
        where => {
            const { hook, cam, pressed, ...at } = open();
            fireTouch(at[where], 'touchstart', from);
            fireTouch(at[where], 'touchmove', by(30, 0));
            fireTouch(at[where], 'touchcancel', by(30, 0));
            /* a move with no start of its own, and a lift: neither drags, nor eats the next click */
            fireTouch(at.bare, 'touchmove', by(90, 0));
            fireTouch(at.bare, 'touchend', by(90, 0));
            expect(cam.panX).toBe(30);
            at.pin.click();
            expect(pressed).toHaveBeenCalledOnce();
            hook.unmount();
        },
    );

    it('MAP-583: a pinch the system takes back does not zoom from its old spread', () => {
        const { hook, bare, cam } = open(2);
        firePinch(bare, bare, 'touchstart', 100);
        fireTouch(bare, 'touchcancel', from);
        firePinch(bare, bare, 'touchmove', 200);
        expect(cam.zoom).toBe(2);
        hook.unmount();
    });

    it('MAP-584: a second finger that lands on a pin pinches, and does not press the pin', () => {
        const { hook, bare, pin, cam } = open(2);
        fireTouch(bare, 'touchstart', from);
        const second = firePinch(bare, pin, 'touchstart', 100);
        firePinch(bare, pin, 'touchmove', 150);
        expect(second.defaultPrevented).toBe(true);
        expect(cam.zoom).toBe(3);
        hook.unmount();
    });
});
