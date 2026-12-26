/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import {
    arrangeMapLabels,
    labelBox,
    labelPriority,
    nameBox,
    overlaps,
    type Box,
} from './map-labels.js';

/* MAP-389: the label of the pin NEXT names is placed before every other label and every place
 * name, is never hidden for want of room, and no place name lies over it. */

const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    width,
    height,
});
const MAP = box(0, 0, 400, 400);

/* jsdom lays nothing out: each element gets the box a browser would measure */
const placeAt = (el: Element, b: Box) => {
    const rect = { ...b, x: b.left, y: b.top, right: b.left + b.width, bottom: b.top + b.height };
    el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
    el.getClientRects = () => [rect] as unknown as DOMRectList;
};

const NEXT_TAG = { width: 120, height: 16 };

function pinEl(cls: string, at: Box, tag = { width: 40, height: 16 }) {
    const pin = document.createElement('button');
    pin.className = `map-landmark ${cls}`;
    const marker = document.createElement('span');
    const text = document.createElement('span');
    text.className = 'landmark-tag';
    pin.append(marker, text);
    placeAt(pin, at);
    placeAt(marker, at);
    placeAt(text, box(0, 0, tag.width, tag.height));
    return pin;
}
const nextPin = (at: Box) => pinEl('is-next-pin', at, NEXT_TAG);
const SPOT = box(190, 190, 20, 20);

function placeName(point: { x: number; y: number }, size = { width: 80, height: 16 }) {
    const el = document.createElement('div');
    el.className = 'map-place-name';
    const text = document.createElement('span');
    el.append(text);
    placeAt(el, box(point.x, point.y, 0, 0));
    placeAt(text, box(0, 0, size.width, size.height));
    return { el, size, point };
}

function arrange(...els: HTMLElement[]) {
    const viewport = document.createElement('div');
    placeAt(viewport, MAP);
    viewport.append(...els);
    arrangeMapLabels(viewport);
}

describe('MAP-389: the Next label is placed first', () => {
    it('ranks ahead of a spotlit pin', () => {
        const rank = (cls: string) => {
            const e = document.createElement('button');
            e.className = cls;
            return labelPriority(e);
        };
        expect(rank('map-landmark is-next-pin')).toBeLessThan(rank('map-landmark is-spotlight'));
    });

    it('takes the right of a spot before a spotlit pin and an ordinary one at it', () => {
        const spot = pinEl('is-spotlight', SPOT);
        const plain = pinEl('role-item', SPOT);
        const next = nextPin(SPOT);
        arrange(spot, plain, next);
        expect(next.dataset.labelSide).toBe('right');
        expect(spot.dataset.labelSide).toBe('left');
    });

    it('is never hidden, though no side is free', () => {
        /* in the corner only the right is inside the map, and a pin's marker is on it */
        const corner = box(0, 0, 20, 20);
        const next = nextPin(corner);
        const blocker = pinEl('role-item', box(25, 0, 20, 20));
        const plain = pinEl('role-item', box(0, 0, 20, 20));
        arrange(plain, blocker, next);
        expect(plain.dataset.labelSide).toBe('hidden');
        expect(next.dataset.labelSide).toBe('right');
    });

    it('is shown on the right side of a pin with room on none of the other sides', () => {
        const next = nextPin(box(0, 0, 20, 20));
        arrange(next);
        expect(next.dataset.labelSide).toBe('right');
    });

    it('keeps every other label off it', () => {
        const next = nextPin(SPOT);
        const others = [1, 2, 3].map(() => pinEl('role-item', SPOT));
        arrange(...others, next);
        const nextLabel = box(215, 192, NEXT_TAG.width, NEXT_TAG.height);
        expect(next.dataset.labelSide).toBe('right');
        const shown = others.flatMap(o => {
            const side = o.dataset.labelSide;
            return side === 'right' || side === 'left' || side === 'below' || side === 'above'
                ? [labelBox(SPOT, { width: 40, height: 16 }, side)]
                : [];
        });
        expect(shown.length).toBeGreaterThan(0);
        expect(shown.some(b => overlaps(b, nextLabel))).toBe(false);
    });
});

describe('MAP-389: a place name gives way to the Next label', () => {
    it('moves off the label, or fades, never lies over it', () => {
        const next = nextPin(SPOT);
        /* a name whose own spot is where the label goes */
        const name = placeName({ x: 270, y: 200 });
        arrange(name.el, next);
        const label = box(215, 192, NEXT_TAG.width, NEXT_TAG.height);
        expect(next.dataset.labelSide).toBe('right');
        if (name.el.dataset.spot === 'hidden') return;
        const dx = Number.parseFloat(name.el.style.getPropertyValue('--name-dx'));
        const dy = Number.parseFloat(name.el.style.getPropertyValue('--name-dy'));
        const placed = nameBox({ x: name.point.x, y: name.point.y }, name.size, { dx, dy });
        expect(overlaps(placed, label)).toBe(false);
    });

    it('still shows the name when it has another spot, so it is moved and not dropped', () => {
        const next = nextPin(SPOT);
        const name = placeName({ x: 270, y: 200 });
        arrange(name.el, next);
        expect(name.el.dataset.spot).toBe('shown');
    });
});
