import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { DOUBLE_TAP_ZOOM, KEY_ZOOM_STEP, wheelZoomFactor } from './mapZoomGestures.js';
import { useMapGestures, type GestureEnv } from './useMapGestures.js';

/* MAP-43: the map zooms beside its button. Driven through useMapGestures, so a handler
 * that isn't registered on the stage fails here too. */

/* the closest the map under test zooms */
const MAX_ZOOM = 8;

function setup(zoom: number, closest = MAX_ZOOM) {
    const stage = document.createElement('div');
    stage.tabIndex = 0;
    stage.innerHTML =
        '<div id="bare"></div><button class="map-landmark" id="pin"></button>' +
        '<button id="tool"></button><input id="field" /><select id="pick"></select>' +
        '<div class="spot-popover"><input id="note" /><button id="done"></button></div>';
    document.body.append(stage);
    const zoomTo = vi.fn<(zoom: number, clientX?: number, clientY?: number) => void>();
    const env: GestureEnv = {
        stageElRef: { current: stage },
        camRef: { current: { zoom, panX: 0, panY: 0, follow: false } },
        angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
        setAngles3d: () => undefined,
        applyCameraDom: () => undefined,
        syncHudState: () => undefined,
        clampPan: (_zoom, panX, panY) => ({ panX, panY }),
        maxZoom: () => closest,
        tookZoom: () => undefined,
        gesturesEnabledRef: { current: false },
        hasMeshRef: { current: false },
        recomputeStageGeometryRef: { current: () => undefined },
        zoomAroundPointRef: { current: zoomTo },
        suppressTapUntilRef: { current: 0 },
        openNoteAtClientPosRef: { current: null },
        bareTapRef: { current: null },
    };
    const hook = renderHook(() => useMapGestures(env));
    const get = (id: string): HTMLElement => {
        const el = stage.querySelector<HTMLElement>(`#${id}`);
        if (!el) throw new Error(`no ${id}`);
        return el;
    };
    return { stage, zoomTo, hook, get };
}

const dblclick = (el: HTMLElement) =>
    el.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 70, clientY: 40 }),
    );
const key = (el: HTMLElement, k: string, mods: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
    el.dispatchEvent(e);
    return e;
};

afterEach(() => document.body.replaceChildren());

describe('MAP-43: double-click, the single-pointer zoom', () => {
    it.each([
        ['the whole map', 1, DOUBLE_TAP_ZOOM],
        ['a little zoomed in', 1.25, DOUBLE_TAP_ZOOM],
        ['at the toggle', 1.3, DOUBLE_TAP_ZOOM],
        ['just past the toggle', 1.31, 1],
        ['zoomed in', 2, 1],
        ['zoomed all the way in', 6, 1],
    ])(
        'MAP-43: on %s (zoom %s), a double-click on the bare map zooms to %s about the pointer',
        (_, from, to) => {
            const { zoomTo, hook, get } = setup(from);
            dblclick(get('bare'));
            expect(zoomTo).toHaveBeenCalledExactlyOnceWith(to, 70, 40);
            hook.unmount();
        },
    );

    it.each([['pin'], ['tool'], ['note']])('a double-click on a %s is its own, not a zoom', id => {
        const { zoomTo, hook, get } = setup(1);
        dblclick(get(id));
        expect(zoomTo).not.toHaveBeenCalled();
        hook.unmount();
    });
});

describe('MAP-43: + and − on the keyboard', () => {
    it.each([
        ['+', 2 * KEY_ZOOM_STEP],
        ['=', 2 * KEY_ZOOM_STEP],
        ['-', 2 / KEY_ZOOM_STEP],
        ['_', 2 / KEY_ZOOM_STEP],
    ])('%s with the map focused zooms about its centre', (k, to) => {
        const { stage, zoomTo, hook } = setup(2);
        stage.focus();
        const e = key(stage, k);
        expect(zoomTo).toHaveBeenCalledExactlyOnceWith(to);
        expect(e.defaultPrevented).toBe(true);
        hook.unmount();
    });

    it("MAP-43: + on a card's own button is the card's, not a zoom", () => {
        const { zoomTo, hook, get } = setup(1);
        const e = key(get('done'), '+');
        expect(zoomTo).not.toHaveBeenCalled();
        expect(e.defaultPrevented).toBe(false);
        hook.unmount();
    });

    it('+ on a focused pin zooms too: the pin is on the map', () => {
        const { zoomTo, hook, get } = setup(1);
        key(get('pin'), '+');
        expect(zoomTo).toHaveBeenCalledExactlyOnceWith(KEY_ZOOM_STEP);
        hook.unmount();
    });

    it.each([
        ['typed in a note', 'note', {}],
        ['typed in a field on the map, outside any card', 'field', {}],
        ['on a dropdown on the map (the floor picker)', 'pick', {}],
        ['with Ctrl (the page zoom)', 'bare', { ctrlKey: true }],
        ['with Meta (the page zoom)', 'bare', { metaKey: true }],
        ['with Alt', 'bare', { altKey: true }],
    ])('+ %s is left to the browser', (_, id, mods) => {
        const { zoomTo, hook, get } = setup(1);
        const e = key(get(id), '+', mods);
        expect(zoomTo).not.toHaveBeenCalled();
        expect(e.defaultPrevented).toBe(false);
        hook.unmount();
    });

    it('MAP-43: other keys do nothing and are left to the page', () => {
        const { stage, zoomTo, hook } = setup(1);
        const events = ['a', 'Enter', 'Tab'].map(k => key(stage, k));
        expect(zoomTo).not.toHaveBeenCalled();
        expect(events.map(e => e.defaultPrevented)).toEqual([false, false, false]);
        hook.unmount();
    });
});

describe('MAP-43: the wheel and a trackpad', () => {
    it('MAP-634: the wheel goes as close as the floor does, and stops there', () => {
        const turn = (zoom: number, closest: number) => {
            const { zoomTo, hook, get } = setup(zoom, closest);
            get('bare').dispatchEvent(
                new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }),
            );
            hook.unmount();
            return zoomTo.mock.calls[0]?.[0];
        };
        expect(turn(MAX_ZOOM, 12)).toBeCloseTo(MAX_ZOOM * 1.18);
        expect(turn(11.5, 12)).toBe(12);
        expect(turn(MAX_ZOOM, MAX_ZOOM)).toBeUndefined();
    });

    const w = (deltaY: number, deltaMode = 0, ctrlKey = false) =>
        wheelZoomFactor({ deltaY, deltaMode, ctrlKey });

    it.each([
        ['a mouse notch in', -100, 0, 1.18],
        ['a mouse notch out', 100, 0, 1 / 1.18],
        ['three lines in (Firefox)', -3, 1, 1.18],
        ['a page out', 1, 2, 1 / 1.18],
        ['a fast flick', -400, 0, 1.18],
    ])('MAP-43: %s is one whole step, never more', (_, deltaY, mode, factor) => {
        expect(w(deltaY, mode)).toBeCloseTo(factor, 6);
    });

    it('MAP-43: a trackpad scroll (deltas well under a notch) zooms in proportion, not a whole step', () => {
        const quarter = w(-25);
        expect(quarter).toBeGreaterThan(1);
        expect(quarter).toBeCloseTo(Math.pow(1.18, 0.25), 6);
    });

    it('MAP-43: a trackpad pinch (a few px, ctrlKey) zooms by a little per event, faster than a scroll', () => {
        const pinchIn = w(-4, 0, true);
        expect(pinchIn).toBeGreaterThan(w(-4));
        expect(pinchIn).toBeLessThan(1.05);
        expect(w(4, 0, true)).toBeCloseTo(1 / pinchIn, 6);
    });

    it('a wheel event over the map zooms about the pointer and keeps the page from scrolling', () => {
        const { zoomTo, hook, get } = setup(2);
        const e = new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: -2,
            ctrlKey: true,
            clientX: 30,
            clientY: 20,
        });
        get('bare').dispatchEvent(e);
        expect(zoomTo).toHaveBeenCalledOnce();
        const [to, x, y] = zoomTo.mock.calls[0] ?? [];
        expect([x, y]).toEqual([30, 20]);
        expect(to).toBeCloseTo(2 * Math.exp(0.02), 6);
        expect(e.defaultPrevented).toBe(true);
        hook.unmount();
    });

    it('MAP-43: the wheel over a card scrolls the card, not the map', () => {
        const { zoomTo, hook, get } = setup(2);
        const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 });
        get('done').dispatchEvent(e);
        expect(zoomTo).not.toHaveBeenCalled();
        expect(e.defaultPrevented).toBe(false);
        hook.unmount();
    });

    it.each([
        ['out on the whole map', 1, 100],
        ['in at the closest zoom', MAX_ZOOM, -100],
    ])('MAP-43: the wheel %s is left to the page, which scrolls', (_, zoom, deltaY) => {
        const { zoomTo, hook, get } = setup(zoom);
        const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY });
        get('bare').dispatchEvent(e);
        expect(zoomTo).not.toHaveBeenCalled();
        expect(e.defaultPrevented).toBe(false);
        hook.unmount();
    });
});
