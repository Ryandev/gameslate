/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    arrangeMapLabels,
    labelBox,
    labelPriority,
    nameBox,
    overlaps,
    type Box,
} from './map-labels.js';
import { NEXT_RING_MIN_PX, NEXT_RING_PAD_PX, nextRingBox, splitName } from './next-pin.js';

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
/* a pin 10 px to the left of it: clear of the pin, its right label would be over the ring */
const BESIDE = box(160, 190, 20, 20);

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
        const spot = pinEl('is-spotlight', BESIDE);
        const plain = pinEl('role-item', BESIDE);
        const next = nextPin(SPOT);
        arrange(spot, plain, next);
        expect(next.dataset.labelSide).toBe('right');
        expect(spot.dataset.labelSide).toBe('left');
    });

    it('takes the first side free of every pin, number and the player', () => {
        const next = nextPin(SPOT);
        /* a pin where the right label goes: the left is the first side free */
        const blocker = pinEl('role-item', box(230, 190, 20, 20));
        arrange(blocker, next);
        expect(next.dataset.labelSide).toBe('left');
    });

    it('is on the right side of a pin with room on every side', () => {
        const next = nextPin(SPOT);
        arrange(next);
        expect(next.dataset.labelSide).toBe('right');
    });

    it('keeps every other label off it', () => {
        const next = nextPin(SPOT);
        const others = [1, 2, 3].map(() => pinEl('role-item', BESIDE));
        arrange(...others, next);
        const nextLabel = box(226, 192, NEXT_TAG.width, NEXT_TAG.height);
        expect(next.dataset.labelSide).toBe('right');
        const shown = others.flatMap(o => {
            const side = o.dataset.labelSide;
            return side === 'right' || side === 'left' || side === 'below' || side === 'above'
                ? [labelBox(BESIDE, { width: 40, height: 16 }, side)]
                : [];
        });
        expect(shown.length).toBeGreaterThan(0);
        expect(shown.some(b => overlaps(b, nextLabel))).toBe(false);
    });
});

/* MAP-396: with no side free of pins, numbers and the player, the ring stays and the label goes */
describe('MAP-396: no side free, the label goes', () => {
    /* in the corner only the right is inside the map, and another pin's marker is on it */
    const corner = box(0, 0, 20, 20);

    it('hides the label when a pin is on the only side inside the map', () => {
        const next = nextPin(corner);
        arrange(pinEl('role-item', box(35, 0, 20, 20)), next);
        expect(next.dataset.labelSide).toBe('hidden');
    });

    it('hides it rather than lie over a group\u2019s number or the player', () => {
        for (const cls of ['map-cluster', 'player-pin']) {
            const next = nextPin(corner);
            const other = document.createElement('div');
            other.className = cls;
            placeAt(other, box(35, 0, 20, 20));
            arrange(other, next);
            expect(next.dataset.labelSide).toBe('hidden');
        }
    });

    it('is on the right with nothing in the way, in the same corner', () => {
        const next = nextPin(corner);
        arrange(next);
        expect(next.dataset.labelSide).toBe('right');
    });
});

/* MAP-426: the Map never says less with the mark on: "Next: <name>", else "<name>", else "Next" */
describe('MAP-426: the words the Next label falls back to', () => {
    const PARTS = { word: 30, colon: 10, name: 70 };
    const HEIGHT = 16;
    /* the pin hangs its words as the page draws them: "Next", ": " and the name, one after another */
    /* a name of two words is drawn in halves with a break between: its two-line form */
    function addHalves(name: Element, lines: { a: number; b: number }) {
        for (const [part, w] of [
            ['next-a', lines.a],
            ['next-br', 0],
            ['next-b', lines.b],
        ] as const) {
            const half = document.createElement('span');
            half.className = part;
            placeAt(half, box(0, 0, w, HEIGHT));
            name.append(half);
        }
    }
    function namedNext(at: Box, lines?: { a: number; b: number }) {
        const pin = pinEl('is-next-pin', at, {
            width: PARTS.word + PARTS.colon + PARTS.name,
            height: HEIGHT,
        });
        const tag = pin.querySelector('.landmark-tag');
        for (const [cls, width] of [
            ['next-word', PARTS.word],
            ['next-colon', PARTS.colon],
            ['next-name', PARTS.name],
        ] as const) {
            const span = document.createElement('span');
            span.className = cls;
            placeAt(span, box(0, 0, width, HEIGHT));
            tag?.append(span);
            if (cls === 'next-name' && lines) addHalves(span, lines);
        }
        return pin;
    }
    /* the pin near the left edge: nothing fits left, above or below once the others are blocked,
     * and how far the right is free depends on the blocker */
    const AT = box(10, 190, 20, 20);
    const above = () => pinEl('role-item', box(0, 150, 60, 25));
    const below = () => pinEl('role-item', box(0, 225, 60, 20));
    const crowded = (blockerLeft: number, lines?: { a: number; b: number }) => {
        const next = namedNext(AT, lines);
        arrange(above(), below(), pinEl('role-item', box(blockerLeft, 190, 20, 20)), next);
        return next;
    };

    it('says "Next: <name>" where it fits', () => {
        const next = crowded(300);
        expect(next.dataset.labelSide).toBe('right');
        expect(next.dataset.nextForm).toBe('full');
    });

    it('falls to the name alone where only that fits', () => {
        /* right of the ring from 46: 46 to 140 is 94 wide, the full words are 110, the name 70 */
        const next = crowded(140);
        expect(next.dataset.labelSide).toBe('right');
        expect(next.dataset.nextForm).toBe('name');
    });

    it('falls to "Next" where only that fits', () => {
        /* 46 to 90 is 44 wide: the name (70) does not fit, "Next" (30) does */
        const next = crowded(90);
        expect(next.dataset.labelSide).toBe('right');
        expect(next.dataset.nextForm).toBe('word');
    });

    it('has no label only when not even "Next" fits', () => {
        /* 46 to 70 is 24 wide */
        const next = crowded(70);
        expect(next.dataset.labelSide).toBe('hidden');
    });

    it('has no two-line form for a name of one word: it goes from the name alone to "Next"', () => {
        const next = crowded(90);
        expect(next.querySelector('.next-br')).toBeNull();
        expect(next.dataset.nextForm).toBe('word');
    });

    it('goes straight to "Next" for a pin the level draws "?": it has no name to fall back to', () => {
        const next = pinEl('is-next-pin', AT, { width: PARTS.word, height: HEIGHT });
        arrange(above(), below(), pinEl('role-item', box(140, 190, 20, 20)), next);
        expect(next.dataset.labelSide).toBe('right');
        /* its one form, "Next": no name part to show or keep */
        expect(next.dataset.nextForm).toBe('full');
        expect(next.querySelector('.next-name')).toBeNull();
    });

    it('measures the full words again each pass, so a freed side brings the full label back', () => {
        const next = namedNext(AT);
        const blocker = pinEl('role-item', box(140, 190, 20, 20));
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        viewport.append(above(), below(), blocker, next);
        arrangeMapLabels(viewport);
        expect(next.dataset.nextForm).toBe('name');
        placeAt(blocker, box(300, 190, 20, 20));
        placeAt(blocker.firstElementChild as Element, box(300, 190, 20, 20));
        arrangeMapLabels(viewport);
        expect(next.dataset.nextForm).toBe('full');
        /* and when nothing fits any more, no form is left from the pass before */
        placeAt(blocker, box(70, 190, 20, 20));
        placeAt(blocker.firstElementChild as Element, box(70, 190, 20, 20));
        arrangeMapLabels(viewport);
        expect(next.dataset.labelSide).toBe('hidden');
        expect(next.dataset.nextForm).toBeUndefined();
    });
});

/* MAP-426: a name of two words or more also has a form on two lines, half as wide */
describe('MAP-426: the name on two lines', () => {
    const LINES = { a: 36, b: 34 };
    const AT = box(10, 190, 20, 20);
    const above = () => pinEl('role-item', box(0, 150, 60, 25));
    const below = () => pinEl('role-item', box(0, 225, 60, 20));
    /* "Next" 30 wide, ": " 10, the name 70 (halves 36 and 34): the right side is free up to the wall */
    const place = (wallLeft: number, lines: { a: number; b: number } | null = LINES) => {
        const parts = pinEl('is-next-pin', AT, { width: 110, height: 16 });
        const tag = parts.querySelector('.landmark-tag');
        for (const [cls, width] of [
            ['next-word', 30],
            ['next-colon', 10],
            ['next-name', 70],
        ] as const) {
            const span = document.createElement('span');
            span.className = cls;
            placeAt(span, box(0, 0, width, 16));
            tag?.append(span);
            if (cls === 'next-name' && lines) {
                for (const [part, w] of [
                    ['next-a', lines.a],
                    ['next-br', 0],
                    ['next-b', lines.b],
                ] as const) {
                    const half = document.createElement('span');
                    half.className = part;
                    placeAt(half, box(0, 0, w, 16));
                    span.append(half);
                }
            }
        }
        arrange(above(), below(), pinEl('role-item', box(wallLeft, 190, 20, 20)), parts);
        return parts;
    };

    it('takes the two lines where the name alone does not fit and they do', () => {
        /* 46 to 90 is 44 wide: the name (70) does not, the wider half (36) does */
        const next = place(90);
        expect(next.dataset.labelSide).toBe('right');
        expect(next.dataset.nextForm).toBe('lines');
    });

    it('still takes the name alone first, where it fits', () => {
        expect(place(140).dataset.nextForm).toBe('name');
    });

    it('falls to "Next" where not even the two lines fit', () => {
        /* 46 to 78 is 32 wide: the halves (36) do not, "Next" (30) does */
        expect(place(78).dataset.nextForm).toBe('word');
    });

    it('is not tried for a name with no break in it', () => {
        expect(place(90, null).dataset.nextForm).toBe('word');
    });
});

describe('MAP-426: where a name breaks for two lines', () => {
    it.each([
        ["The Keep's throne room", ["The Keep's", 'throne room']],
        ['Minotaur and Werewolf', ['Minotaur', 'and Werewolf']],
        ['Echo of Bat', ['Echo', 'of Bat']],
        ['Gravity Boots', ['Gravity', 'Boots']],
        ['  Spaced   out  name ', ['Spaced', 'out name']],
    ])('breaks %s between words, near the middle', (name, halves) => {
        expect(splitName(name)).toEqual(halves);
    });

    it('has no break in a name of one word', () => {
        expect(splitName('Hippogryph')).toBeNull();
        expect(splitName('')).toBeNull();
    });
});

/* MAP-397: a boss fight puts the pin's name back (MAP-366), but the Next pin's label is placed once */
describe('MAP-397: a fought boss pin that is the Next pin', () => {
    const fought = (at: Box) => {
        const next = nextPin(at);
        next.dataset.foughtBy = 'actor-1';
        return next;
    };

    it('keeps the side its label was first given', () => {
        const next = fought(SPOT);
        arrange(next);
        expect(next.dataset.labelSide).toBe('right');
        expect('nameKept' in next.dataset).toBe(false);
    });

    it('stays hidden when it had no room, never placed a second time', () => {
        const next = fought(box(0, 0, 20, 20));
        arrange(pinEl('role-item', box(35, 0, 20, 20)), next);
        expect(next.dataset.labelSide).toBe('hidden');
        expect('nameKept' in next.dataset).toBe(false);
    });

    it('still gives another fought boss pin its name back', () => {
        const other = pinEl('role-boss', box(50, 50, 20, 20));
        other.dataset.foughtBy = 'actor-2';
        arrange(other);
        expect('nameKept' in other.dataset).toBe(true);
    });
});

/* MAP-395: the ring, 7 px past the pin, is the pin as far as any label is concerned */
describe('MAP-395: the ring is the pin\u2019s box for labels', () => {
    const RING = box(179, 179, 42, 42);

    it('hangs the label off the ring: above, clear of it, not 2 px off the pin', () => {
        const next = nextPin(SPOT);
        /* markers on the right, left and below, and one in the strip a pin-anchored label above would use */
        const blockers = [
            pinEl('role-item', box(225, 190, 20, 20)),
            pinEl('role-item', box(155, 190, 20, 20)),
            pinEl('role-item', box(190, 225, 20, 20)),
            pinEl('role-item', box(300, 160, 20, 10)),
        ];
        const strip = pinEl('role-item', box(190, 160, 20, 10));
        arrange(...blockers, strip, next);
        expect(next.dataset.labelSide).not.toBe('above');
        expect(overlaps(labelBox(RING, NEXT_TAG, 'above'), RING)).toBe(false);
    });

    it('keeps a neighbour\u2019s label off the ring, not just off the pin', () => {
        const next = nextPin(SPOT);
        const neighbour = pinEl('role-item', box(190, 150, 20, 20));
        const right = pinEl('role-item', box(225, 150, 20, 20));
        const left = pinEl('role-item', box(155, 150, 20, 20));
        arrange(neighbour, right, left, next);
        /* below would be 172 to 188: clear of the pin (190), over the ring (from 183) */
        expect(neighbour.dataset.labelSide).not.toBe('below');
    });

    it('is a pin\u2019s box and 7 px on every side', () => {
        expect(nextRingBox(box(190, 190, 28, 28))).toEqual(box(183, 183, 42, 42));
    });

    it('is at least 42 px round a small dot, about the dot\u2019s centre (MAP-398)', () => {
        expect(nextRingBox(box(190, 190, 13, 13))).toEqual(box(175.5, 175.5, 42, 42));
        expect(nextRingBox(box(190, 190, 40, 13))).toEqual(box(183, 175.5, 54, 42));
    });
});

describe('MAP-389: a place name gives way to the Next label', () => {
    it('moves off the label, or fades, never lies over it', () => {
        const next = nextPin(SPOT);
        /* a name whose own spot is where the label goes */
        const name = placeName({ x: 270, y: 200 });
        arrange(name.el, next);
        const label = box(226, 192, NEXT_TAG.width, NEXT_TAG.height);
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

/* the one rule that draws the mark keeps to the numbers the label pass measures with */
describe('MAP-395, MAP-396, MAP-398: the stylesheet follows the label pass', () => {
    const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');

    it('draws the ring NEXT_RING_PAD_PX past the pin', () => {
        expect(css).toMatch(/\.is-next-pin::after \{[^}]*width: max\(calc\(100% \+ 14px\), 42px\)/);
        expect(css).toMatch(
            /\.is-next-pin::after \{[^}]*height: max\(calc\(100% \+ 14px\), 42px\)/,
        );
        expect([NEXT_RING_PAD_PX, NEXT_RING_MIN_PX]).toEqual([7, 42]);
    });

    it('hangs the label off the ring: 5 px beside it, 2 px above or below', () => {
        const rule = (side: string) =>
            new RegExp(
                `is-next-pin\\[data-label-side='${side}'\\] \\.landmark-tag \\{([^}]*)\\}`,
            ).exec(css)?.[1] ?? '';
        expect(rule('left')).toContain('margin-right: 12px');
        expect(rule('below')).toContain('margin-top: 9px');
        expect(rule('above')).toContain('margin-bottom: 9px');
        expect(css).toMatch(/\.is-next-pin \.landmark-tag \{[^}]*margin-left: 12px/);
    });

    it('hides a label with no side, whatever else shows it', () => {
        expect(
            /is-next-pin\[data-label-side='hidden'\] \.landmark-tag \{[^}]*visibility: hidden !important/.test(
                css,
            ),
        ).toBe(true);
    });
});

describe('MAP-426: the stylesheet shows the form the label pass chose', () => {
    const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');

    it('lays the break between the halves as a block, only for the two-line form', () => {
        expect(css).toMatch(/\[data-next-form='lines'\] \.next-br \{[^}]*display: block/);
        const hide = /([^{}]*data-next-form[^{}]*)\{[^}]*display: none/.exec(css)?.[1] ?? '';
        expect(hide).toContain("[data-next-form='lines'] .next-word");
        expect(hide).toContain("[data-next-form='lines'] .next-colon");
        expect(hide).not.toContain("[data-next-form='lines'] .next-name");
    });

    it('hides "Next" and the colon for the name alone, the colon and the name for "Next"', () => {
        const rule = /([^{}]*data-next-form[^{}]*)\{([^}]*)\}/.exec(css);
        const selector = rule?.[1] ?? '';
        expect(rule?.[2]).toContain('display: none');
        for (const [form, part] of [
            ['name', 'next-word'],
            ['name', 'next-colon'],
            ['word', 'next-colon'],
            ['word', 'next-name'],
        ])
            expect(selector).toContain(`[data-next-form='${form}'] .${part}`);
    });
});
