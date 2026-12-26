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

describe('MAP-385: a stepped-back boss pin takes no tap', () => {
    const fought = (layer: HTMLElement, cx: number, cy: number, by: string) => {
        const pin = pinAt(layer, cx, cy);
        pin.dataset.foughtBy = by;
        return pin;
    };
    const live = (layer: HTMLElement, cx: number, cy: number, id: string) => {
        const pin = pinAt(layer, cx, cy);
        pin.dataset.actorId = id;
        return pin;
    };

    it('MAP-385: a tap on the stepped-back pin goes to a live boss within reach of the tap', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1');
        const boss = live(layer, 112, 100, 'boss-1');
        expect(nearestPin(pin, 108, 100)).toBe(boss);
    });

    it('MAP-385: a boss far from the tap leaves the pin its tap, as another room’s boss must', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1');
        live(layer, 190, 100, 'boss-1');
        expect(nearestPin(pin, 101, 100)).toBe(pin);
    });

    it('MAP-385: a tap on the pin’s label nearer to the boss than to the pin goes to the boss', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1');
        const boss = live(layer, 160, 100, 'boss-1');
        expect(nearestPin(pin, 140, 100)).toBe(boss);
        expect(nearestPin(pin, 110, 100)).toBe(pin);
    });

    it('MAP-385: another pin near the tap takes it, the stepped-back pin taking none', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1');
        const chest = pinAt(layer, 105, 100);
        live(layer, 190, 100, 'boss-1');
        expect(nearestPin(pin, 101, 100)).toBe(chest);
    });

    it('MAP-385: of two live bosses of one pin the one nearer the tap takes it', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1 boss-2');
        live(layer, 90, 100, 'boss-1');
        const second = live(layer, 112, 100, 'boss-2');
        expect(nearestPin(pin, 108, 100)).toBe(second);
    });

    it('MAP-385: a keyboard press on the stepped-back pin opens its live boss, as a tap does', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'boss-1');
        const boss = live(layer, 190, 100, 'boss-1');
        const clicked = vi.fn();
        boss.addEventListener('click', clicked);
        const open = vi.fn();
        openNearestPin(
            {
                detail: 0,
                clientX: 0,
                clientY: 0,
                currentTarget: pin,
                stopPropagation: () => {},
            } as never,
            open,
        );
        expect(clicked).toHaveBeenCalledTimes(1);
        expect(open).not.toHaveBeenCalled();
    });

    it('MAP-385: a tap on the live boss stays with it, though the pin is nearer or as near', () => {
        const layer = document.createElement('div');
        const boss = live(layer, 100, 100, 'boss-1');
        fought(layer, 100, 100, 'boss-1');
        expect(nearestPin(boss, 100, 100)).toBe(boss);
        const other = document.createElement('div');
        const b2 = live(other, 100, 100, 'boss-2');
        fought(other, 112, 100, 'boss-2');
        expect(nearestPin(b2, 110, 100)).toBe(b2);
    });

    it('MAP-385: a pin whose boss is not among the drawn ones is tapped as any pin', () => {
        const layer = document.createElement('div');
        const pin = fought(layer, 100, 100, 'gone');
        live(layer, 190, 100, 'boss-1');
        expect(nearestPin(pin, 101, 100)).toBe(pin);
    });
});
