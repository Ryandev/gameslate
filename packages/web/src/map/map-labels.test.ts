/** @vitest-environment jsdom */
import { guardNotNull } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import {
    arrangeMapLabels,
    labelBox,
    nameBox,
    nameSpots,
    overlaps,
    placeLabels,
    placeNames,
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

/* MAP-31: a place name sits on its point, steps aside off what it would cover, and fades out
 * when nothing is free; never merged with another */
describe('nameSpots and nameBox', () => {
    it('tries its point first, then a step each way, the corners, then a second line', () => {
        /* a 40×16 name: a step up or down is 15 + 8, sideways 15 + 20, a second line 23 + 18 */
        expect(nameSpots({ width: 40, height: 16 })).toEqual([
            { dx: 0, dy: 0 },
            { dx: 0, dy: -23 },
            { dx: 0, dy: 23 },
            { dx: -35, dy: 0 },
            { dx: 35, dy: 0 },
            { dx: -35, dy: -23 },
            { dx: 35, dy: -23 },
            { dx: -35, dy: 23 },
            { dx: 35, dy: 23 },
            { dx: 0, dy: -41 },
            { dx: 0, dy: 41 },
        ]);
    });

    it('puts the box at the offset, as the CSS moves the text', () => {
        expect(nameBox({ x: 100, y: 100 }, { width: 40, height: 16 }, { dx: 0, dy: -23 })).toEqual(
            box(80, 69, 40, 16),
        );
    });
});

describe('placeNames', () => {
    const nameAt = (id: string, x: number, y: number) => ({
        id,
        at: { x, y },
        width: 60,
        height: 16,
    });
    const spots = (names: ReturnType<typeof nameAt>[], obstacles: Box[] = [], soft: Box[] = []) =>
        Object.fromEntries(
            placeNames(names, obstacles, MAP, soft).map(p => [
                p.name.id,
                p.spot === 'hidden' ? 'hidden' : `${p.spot.dx},${p.spot.dy}`,
            ]),
        );

    /* [names, obstacles, soft obstacles (the player), each name's spot] */
    type Row = [ReturnType<typeof nameAt>[], Box[], Box[], Record<string, string>];
    it.each<[string, Row]>([
        ['a lone name sits on its point', [[nameAt('a', 100, 100)], [], [], { a: '0,0' }]],
        [
            'a pin on the point moves it above',
            [[nameAt('a', 100, 100)], [box(90, 90, 20, 20)], [], { a: '0,-23' }],
        ],
        [
            'two names at one point: the second steps aside, neither merged',
            [[nameAt('a', 100, 100), nameAt('b', 100, 100)], [], [], { a: '0,0', b: '0,-23' }],
        ],
        [
            'it keeps off the player where it can',
            [[nameAt('a', 100, 100)], [], [box(90, 90, 20, 20)], { a: '0,-23' }],
        ],
        [
            'and lies under the player where nothing else is free',
            [
                [nameAt('a', 100, 100)],
                /* free only where the name sits on its point */
                [
                    box(0, 0, 400, 92),
                    box(0, 108, 400, 292),
                    box(0, 0, 70, 400),
                    box(130, 0, 270, 400),
                ],
                [box(90, 90, 20, 20)],
                { a: '0,0' },
            ],
        ],
        [
            'no free spot: it fades out',
            [[nameAt('a', 100, 100)], [box(0, 0, 400, 400)], [], { a: 'hidden' }],
        ],
    ])('%s', (_name, [names, obstacles, soft, expected]) => {
        expect(spots(names, obstacles, soft)).toEqual(expected);
    });

    it('never places a name outside the map', () => {
        expect(spots([nameAt('a', 395, 200)])).toEqual({ a: '-45,0' });
    });
});

describe('arrangeMapLabels', () => {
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
    const pinEl = (spotlit: boolean, extra = '') => {
        const pin = document.createElement('button');
        pin.className = `map-landmark${spotlit ? ' is-spotlight' : ''}${extra}`;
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
        arrangeMapLabels(viewport);
        return { plain: plain.dataset.labelSide, spotlit: spotlit.dataset.labelSide };
    };

    it('lets the spotlit pin choose first, and ignores a player not drawn yet', () => {
        expect(scene('0')).toEqual({ spotlit: 'right', plain: 'left' });
    });

    describe('MAP-373: a pin still to be found chooses before a done one', () => {
        /* the pins sit on one spot: the first to choose gets the right, the next the left */
        const sides = (classes: string[]) => {
            const viewport = document.createElement('div');
            placeAt(viewport, MAP);
            const pins = classes.map(c => pinEl(false, c));
            viewport.append(...pins);
            arrangeMapLabels(viewport);
            return pins.map(p => p.dataset.labelSide);
        };
        it('names the one still to be found, not the ticked one', () => {
            expect(sides([' is-done', ''])).toEqual(['left', 'right']);
            expect(sides(['', ' is-done'])).toEqual(['right', 'left']);
        });
        it('keeps an unbeaten boss ahead of both', () => {
            expect(sides(['', ' role-boss', ' is-done'])).toEqual(['left', 'right', 'below']);
        });
        it('keeps the old order between two pins both to be found', () => {
            expect(sides(['', ''])).toEqual(['left', 'right']);
        });
        it('names both when they do not collide', () => {
            const viewport = document.createElement('div');
            placeAt(viewport, MAP);
            const a = pinEl(false, ' is-done');
            const b = pinEl(false);
            placeAt(a, box(300, 300, 20, 20));
            placeAt(a.children[0]!, box(300, 300, 20, 20));
            viewport.append(a, b);
            arrangeMapLabels(viewport);
            expect([a.dataset.labelSide, b.dataset.labelSide]).toEqual(['right', 'right']);
        });
    });

    it("MAP-516: keeps labels off the number on a way out's door", () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const other = pinEl(false);
        const exit = pinEl(false);
        const square = document.createElement('span');
        square.className = 'number-square is-corner';
        const [door] = exit.children;
        guardNotNull(door, 'no door');
        door.append(square);
        /* the door is clear of the other pin's label, its number is not */
        const at = box(125, 108, 22, 22);
        placeAt(exit, at);
        placeAt(door, at);
        placeAt(square, box(118, 100, 16, 16));
        viewport.append(other, exit);
        arrangeMapLabels(viewport);
        expect(other.dataset.labelSide).toBe('left');
        square.remove();
        arrangeMapLabels(viewport);
        expect(other.dataset.labelSide).toBe('right');
    });

    it('keeps labels off a drawn player', () => {
        expect(scene('1')).toEqual({ spotlit: 'left', plain: 'above' });
    });

    it('MAP-31: places names first, off the pins, and keeps pin labels off them', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const pin = pinEl(false);
        const name = document.createElement('div');
        name.className = 'map-place-name';
        const text = document.createElement('span');
        name.append(text);
        /* its point is the pin's: centred it would cover the pin, so it goes above; the pin's
         * label then can't go above too */
        placeAt(name, box(100, 100, 0, 0));
        placeAt(text, box(0, 0, 60, 16));
        viewport.append(name, pin);
        arrangeMapLabels(viewport);
        expect([name.dataset.spot, name.style.getPropertyValue('--name-dy')]).toEqual([
            'shown',
            '-23.0px',
        ]);
        expect(pin.dataset.labelSide).toBe('right');
        /* a name where the pin's label would go right takes that side away */
        const wide = document.createElement('div');
        wide.className = 'map-place-name';
        const wideText = document.createElement('span');
        wide.append(wideText);
        placeAt(wide, box(140, 100, 0, 0));
        placeAt(wideText, box(0, 0, 40, 16));
        viewport.append(wide);
        arrangeMapLabels(viewport);
        expect(wide.style.getPropertyValue('--name-dx')).toBe('0.0px');
        expect(pin.dataset.labelSide).toBe('left');
    });

    /* COOP-07 */
    it('COOP-07: partner tags choose first, and keep off each other and the pins', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const partnerPin = (at: Box) => {
            const pin = document.createElement('div');
            pin.className = 'partner-pin';
            const mark = document.createElement('svg');
            mark.className = 'partner-mark';
            const tag = document.createElement('span');
            tag.className = 'partner-tag';
            pin.append(mark, tag);
            placeAt(pin, at);
            placeAt(mark, at);
            placeAt(tag, box(0, 0, 40, 16));
            return pin;
        };
        /* two marines on one spot, and a pin's marker beside them */
        const p2 = partnerPin(box(90, 90, 24, 24));
        const p3 = partnerPin(box(90, 90, 24, 24));
        const pin = pinEl(false);
        viewport.append(pin, p2, p3);
        arrangeMapLabels(viewport);
        expect([p2.dataset.labelSide, p3.dataset.labelSide]).toEqual(['right', 'left']);
        /* the pin sits on the same spot: its label takes what's left (below is covered: the mark reaches 4 px lower) */
        expect(pin.dataset.labelSide).toBe('above');
    });

    /* a floor tag (MAP-353): its dot at the way's place, its label hung off the dot like a pin's */
    const tagEl = (dot: Box) => {
        const anchor = document.createElement('button');
        anchor.className = 'map-floor-anchor map-floor-exit';
        const label = document.createElement('span');
        label.className = 'map-floor-label';
        anchor.append(label);
        placeAt(anchor, dot);
        placeAt(label, box(0, 0, 64, 26));
        return anchor;
    };
    const pinAtBox = (b: Box) => {
        const pin = pinEl(false);
        placeAt(pin, b);
        placeAt(pin.firstElementChild as Element, b);
        return pin;
    };
    it('MAP-353: a tag whose right side is under a pin takes a free side, clear of every pin', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        /* the pin covers the way's place and the tag's right side */
        const pin = pinAtBox(box(100, 90, 20, 20));
        const tag = tagEl(box(96, 96, 8, 8));
        viewport.append(pin, tag);
        arrangeMapLabels(viewport);
        expect(tag.dataset.labelSide).toBe('left');
        const side = tag.dataset.labelSide as Exclude<LabelSide, 'hidden'>;
        expect(
            overlaps(
                labelBox(box(96, 96, 8, 8), { width: 64, height: 26 }, side),
                box(100, 90, 20, 20),
            ),
        ).toBe(false);
    });

    it('MAP-353: a pin names its side clear of a tag, which chooses first', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const tag = tagEl(box(200, 200, 8, 8));
        /* the pin's right label would cover the tag's dot */
        const pin = pinAtBox(box(140, 196, 20, 20));
        viewport.append(pin, tag);
        arrangeMapLabels(viewport);
        expect(tag.dataset.labelSide).toBe('right');
        expect(pin.dataset.labelSide).not.toBe('right');
    });

    it('MAP-369: with no side free a tag still shows, as a mark on its dot', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 100, 40));
        const tag = tagEl(box(46, 16, 8, 8));
        viewport.append(tag);
        arrangeMapLabels(viewport);
        expect(tag.dataset.labelSide).toBe('mark');
    });

    /* the mark's dot is 8 px, so -8 is a 24 px square in its middle */
    it.each([
        ['nothing', '', ['-8px', '-8px']],
        ["a pin's middle", 'map-landmark', ['-16px', '-8px']],
        ["a group's count", 'map-cluster', ['-16px', '-8px']],
    ])("MAP-541: beside %s, a mark's tap square is drawn off it", (_what, className, at) => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 100, 40));
        const tag = tagEl(box(46, 16, 8, 8));
        viewport.append(tag);
        if (className) {
            const beside = pinAtBox(box(54, 8, 24, 24));
            beside.className = className;
            viewport.append(beside);
        }
        arrangeMapLabels(viewport);
        const drawn = ['--tag-tap-x', '--tag-tap-y'].map(v => tag.style.getPropertyValue(v));
        expect([tag.dataset.labelSide, tag.style.getPropertyValue('--tag-tap')]).toEqual([
            'mark',
            '24px',
        ]);
        expect(drawn).toEqual(at);
    });

    it('MAP-369: with every side taken, a tag never runs off the map or under a pin', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 120, 60));
        /* the right and the ends of above and below are off the map; a pin takes the left */
        const pin = pinAtBox(box(50, 20, 20, 20));
        const tag = tagEl(box(96, 28, 8, 8));
        viewport.append(pin, tag);
        arrangeMapLabels(viewport);
        expect(tag.dataset.labelSide).toBe('mark');
    });
});
