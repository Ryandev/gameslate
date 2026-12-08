/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import {
    arrangePinLabels,
    labelBox,
    overlaps,
    placeLabels,
    type Box,
    type LabelSide,
} from './map-labels.js';

/* ui-polish-notes item 1: on Doom's E1M1 two "Secret" labels overlapped, and "Player Start" sat
 * under the player's arrow. */

const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    width,
    height,
});
/** a 20 px pin centred on (x, y), with a 40×16 label */
const pinAt = (id: string, x: number, y: number) => ({
    id,
    anchor: box(x - 10, y - 10, 20, 20),
    width: 40,
    height: 16,
});
const MAP = box(0, 0, 400, 400);

describe('labelBox', () => {
    it.each<[Exclude<LabelSide, 'hidden'>, Box]>([
        ['right', box(115, 92, 40, 16)],
        ['left', box(45, 92, 40, 16)],
        ['below', box(80, 112, 40, 16)],
        ['above', box(80, 72, 40, 16)],
    ])('puts the label %s of its pin as the CSS does', (side, expected) => {
        expect(labelBox(box(90, 90, 20, 20), { width: 40, height: 16 }, side)).toEqual(expected);
    });
});

describe('overlaps', () => {
    it.each([
        ['crossing', box(0, 0, 10, 10), box(5, 5, 10, 10), true],
        ['flush edges', box(0, 0, 10, 10), box(10, 0, 10, 10), false],
        ['apart', box(0, 0, 10, 10), box(30, 30, 5, 5), false],
        ['one inside the other', box(0, 0, 50, 50), box(10, 10, 5, 5), true],
    ])('%s: %s', (_name, a, b, expected) => {
        expect(overlaps(a, b)).toBe(expected);
    });
});

describe('placeLabels', () => {
    const sides = (labels: ReturnType<typeof pinAt>[], obstacles: Box[] = [], bounds = MAP) =>
        Object.fromEntries(
            placeLabels(labels, obstacles, bounds).map(({ label, side }) => [label.id, side]),
        );

    it.each<[string, ReturnType<typeof pinAt>[], Box[], Record<string, LabelSide>]>([
        ['a lone label goes right', [pinAt('a', 100, 100)], [], { a: 'right' }],
        [
            'labels far apart all go right',
            [pinAt('a', 100, 100), pinAt('b', 300, 300)],
            [],
            { a: 'right', b: 'right' },
        ],
        [
            'a second label that would cover the first goes left',
            [pinAt('a', 100, 100), pinAt('b', 110, 104)],
            [],
            { a: 'right', b: 'left' },
        ],
        [
            'the player on the right side sends the label left',
            [pinAt('a', 100, 100)],
            [box(112, 90, 26, 26)],
            { a: 'left' },
        ],
        [
            'a pin at the left edge with the right side taken goes below',
            [pinAt('a', 25, 100)],
            [box(40, 90, 20, 20)],
            { a: 'below' },
        ],
        [
            'right, left and below taken: above',
            [pinAt('a', 100, 100)],
            [box(112, 90, 26, 26), box(50, 90, 30, 26), box(80, 110, 40, 30)],
            { a: 'above' },
        ],
        [
            'no free side: hidden',
            [pinAt('a', 100, 100)],
            [
                box(40, 60, 120, 30),
                box(40, 110, 120, 30),
                box(112, 90, 50, 20),
                box(40, 90, 48, 20),
            ],
            { a: 'hidden' },
        ],
    ])('%s', (_name, labels, obstacles, expected) => {
        expect(sides(labels, obstacles)).toEqual(expected);
    });

    it('lets the first label choose first: a later one gives way', () => {
        const crowded = [pinAt('a', 100, 100), pinAt('b', 100, 100), pinAt('c', 100, 100)];
        expect(sides(crowded)).toEqual({ a: 'right', b: 'left', c: 'below' });
    });

    it('never places a label outside the map', () => {
        expect(sides([pinAt('a', 390, 380)], [], MAP)).toEqual({ a: 'left' });
    });
});

describe('arrangePinLabels', () => {
    /* jsdom lays nothing out: each element gets the box a browser would measure */
    const placeAt = (el: Element, b: Box) => {
        const rect = {
            ...b,
            x: b.left,
            y: b.top,
            right: b.left + b.width,
            bottom: b.top + b.height,
        };
        el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
        el.getClientRects = () => [rect] as unknown as DOMRectList;
    };
    const pinEl = (spotlit: boolean) => {
        const pin = document.createElement('button');
        pin.className = `map-landmark${spotlit ? ' is-spotlight' : ''}`;
        const marker = document.createElement('span');
        const tag = document.createElement('span');
        tag.className = 'landmark-tag';
        pin.append(marker, tag);
        placeAt(pin, box(90, 90, 20, 20));
        placeAt(marker, box(90, 90, 20, 20));
        placeAt(tag, box(0, 0, 40, 16));
        return pin;
    };
    /** two pins at one spot, the second spotlit, and the player just right of them */
    const scene = (playerOpacity: string) => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const plain = pinEl(false);
        const spotlit = pinEl(true);
        const player = document.createElement('div');
        player.className = 'player-pin';
        player.style.opacity = playerOpacity;
        placeAt(player, box(112, 90, 26, 26));
        viewport.append(plain, spotlit, player);
        arrangePinLabels(viewport);
        return { plain: plain.dataset.labelSide, spotlit: spotlit.dataset.labelSide };
    };

    it('lets the spotlit pin choose first, and ignores a player not drawn yet', () => {
        expect(scene('0')).toEqual({ spotlit: 'right', plain: 'left' });
    });

    it('keeps labels off a drawn player', () => {
        expect(scene('1')).toEqual({ spotlit: 'left', plain: 'above' });
    });
});
