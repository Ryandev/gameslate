/* @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { nearestPin, openNearestPin } from './pin-hit.js';

/** a marker drawn 12 px across in a 20 px box */
const MARKER = 12;

function pinAt(layer: HTMLElement, cx: number, cy: number, size = 20): HTMLElement {
    const pin = document.createElement('button');
    pin.className = 'map-landmark';
    pin.getBoundingClientRect = () => new DOMRect(cx - size / 2, cy - size / 2, size, size);
    /* the marker drawn inside the pin's box, which has padding round it */
    const marker = document.createElement('span');
    marker.getBoundingClientRect = () =>
        new DOMRect(cx - MARKER / 2, cy - MARKER / 2, MARKER, MARKER);
    pin.append(marker);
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

    /* MAP-559 (#839): a gate is drawn above an ordinary enemy, so a tap where they overlap is the gate's
     * even when the enemy's centre is nearer; a boss, a chest or any other pin is still the nearest's */
    it('MAP-559: gives a tap to an exit that opens a map over a nearer ordinary enemy', () => {
        const layer = document.createElement('div');
        const gate = pinAt(layer, 100, 100);
        gate.classList.add('kind-exit', 'opens-map');
        const enemy = pinAt(layer, 108, 100);
        enemy.classList.add('kind-enemy');
        expect(nearestPin(enemy, 105, 100)).toBe(gate);
        expect(nearestPin(gate, 105, 100)).toBe(gate);
        /* out of the gate's own area: the enemy's */
        expect(nearestPin(gate, 112, 100)).toBe(enemy);
    });

    /* the reader of #845: the gate won across the whole 44 px area, so a tap squarely on an enemy
     * 20 px from the gate opened the gate; it takes only a tap on its own drawn marker (radius 12.5
     * here: half its 20 px box at the 1.25 scale) */
    /* the reader of #845: the gate won across the pin's whole padded box; it takes only a tap on its
     * drawn marker (radius 6 here, half the 12 px marker, not half the 20 px box) */
    it('MAP-559: a tap on an enemy just outside the gate’s drawn marker is the enemy’s', () => {
        const layer = document.createElement('div');
        const gate = pinAt(layer, 100, 100);
        gate.classList.add('kind-exit', 'opens-map');
        const enemy = pinAt(layer, 112, 100);
        enemy.classList.add('kind-enemy');
        expect(nearestPin(enemy, 105, 100)).toBe(gate);
        expect(nearestPin(enemy, 108, 100)).toBe(enemy);
        expect(nearestPin(enemy, 112, 100)).toBe(enemy);
    });

    it('MAP-559: a boss or a chest beside the gate is still the nearest pin’s', () => {
        const layer = document.createElement('div');
        const gate = pinAt(layer, 100, 100);
        gate.classList.add('kind-exit', 'opens-map');
        const boss = pinAt(layer, 118, 100);
        boss.classList.add('kind-enemy', 'is-live-boss');
        expect(nearestPin(gate, 116, 100)).toBe(boss);
        const chest = pinAt(layer, 118, 100);
        chest.classList.add('role-item');
        expect(nearestPin(gate, 116, 100)).not.toBe(gate);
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

describe('MAP-629: a live enemy or person takes the tap from a done pin beneath it', () => {
    const scene = (doneAs: string, liveAt: number) => {
        const layer = document.createElement('div');
        const pin = pinAt(layer, 100, 100);
        pin.className = `map-landmark ${doneAs}`;
        const live = pinAt(layer, liveAt, 100);
        live.className = 'map-landmark kind-enemy is-live-enemy';
        live.dataset.actorId = 'thing_29';
        return { layer, pin, live };
    };

    it('where it covers the pin, wherever the tap lands on the two', () => {
        const { pin, live } = scene('is-done', 104);
        /* the pin's middle is the nearer of the two to each of these */
        for (const x of [90, 100, 101]) expect([x, nearestPin(pin, x, 100)]).toEqual([x, live]);
        expect(nearestPin(live, 100, 100)).toBe(live);
    });

    it('where it only overlaps the pin, on its own drawn marker', () => {
        const { pin, live } = scene('is-done', 110);
        expect(nearestPin(pin, 104.5, 100)).toBe(live);
        expect(nearestPin(pin, 98, 100)).toBe(pin);
    });

    it('but not from one that isn’t done, stays a place, or opens a map', () => {
        for (const as of ['', 'is-done is-place', 'is-done kind-exit opens-map']) {
            const { pin } = scene(as, 104);
            expect([as, nearestPin(pin, 100, 100) === pin]).toEqual([as, true]);
        }
    });

    it('and a pin that isn’t live never takes it so', () => {
        const { layer, pin, live } = scene('is-done', 200);
        const other = pinAt(layer, 104, 100);
        expect(nearestPin(pin, 100, 100)).toBe(pin);
        expect(nearestPin(pin, 104, 100)).toBe(other);
        expect(live.dataset.actorId).toBe('thing_29');
    });

    it('a tap on the pin opens the live one’s card, not the pin’s', () => {
        const { pin, live } = scene('is-done', 104);
        const [openPin, openLive] = [vi.fn(), vi.fn()];
        live.addEventListener('click', openLive);
        openNearestPin(
            {
                detail: 1,
                clientX: 100,
                clientY: 100,
                currentTarget: pin,
                stopPropagation: () => {},
            } as never,
            openPin,
        );
        expect([openPin.mock.calls.length, openLive.mock.calls.length]).toEqual([0, 1]);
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
