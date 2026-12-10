/* @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { nearestPin, openNearestPin } from './pin-hit.js';

function pinAt(layer: HTMLElement, cx: number, cy: number, size = 20): HTMLElement {
    const pin = document.createElement('button');
    pin.className = 'map-landmark';
    pin.getBoundingClientRect = () => new DOMRect(cx - size / 2, cy - size / 2, size, size);
    layer.append(pin);
    return pin;
}

describe('MAP-07: the nearest pin takes a tap', () => {
    it('hands a tap inside one pin’s area to a nearer neighbour', () => {
        const layer = document.createElement('div');
        const a = pinAt(layer, 100, 100);
        const b = pinAt(layer, 130, 100);
        expect(nearestPin(a, 120, 100)).toBe(b);
        expect(nearestPin(a, 105, 100)).toBe(a);
    });

    /* a pin's name label reaches past its 44 px area: a tap at the label's far end was nearer
     * another pin's centre and opened that one (review, 2026-12-10) */
    it('keeps a tap outside every pin’s area, such as on its label, with the pin tapped', () => {
        const layer = document.createElement('div');
        const a = pinAt(layer, 100, 100);
        pinAt(layer, 200, 100);
        expect(nearestPin(a, 170, 100)).toBe(a);
    });

    it('opens the tapped pin when it is nearest, and forwards otherwise', () => {
        const layer = document.createElement('div');
        const a = pinAt(layer, 100, 100);
        const b = pinAt(layer, 130, 100);
        const openA = vi.fn();
        const clicked = vi.fn();
        b.addEventListener('click', clicked);
        const tap = (x: number) =>
            openNearestPin(
                {
                    detail: 1,
                    clientX: x,
                    clientY: 100,
                    currentTarget: a,
                    stopPropagation: () => {},
                } as never,
                openA,
            );
        tap(102);
        expect(openA).toHaveBeenCalledTimes(1);
        tap(125);
        expect(openA).toHaveBeenCalledTimes(1);
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('opens its own pin for a keyboard press or a forwarded tap', () => {
        const layer = document.createElement('div');
        const a = pinAt(layer, 100, 100);
        const b = pinAt(layer, 130, 100);
        const clicked = vi.fn();
        b.addEventListener('click', clicked);
        const open = vi.fn();
        /* at b's centre, so only the detail-0 rule keeps it with a */
        openNearestPin(
            {
                detail: 0,
                clientX: 130,
                clientY: 100,
                currentTarget: a,
                stopPropagation: () => {},
            } as never,
            open,
        );
        expect(open).toHaveBeenCalledTimes(1);
        expect(clicked).not.toHaveBeenCalled();
    });
});
