/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { arrangeMapLabels, labelPriority, type Box } from './map-labels.js';

/* MAP-374, MAP-366: a live boss's name competes with the ordinary labels and wins, and its pin keeps
 * its own name when no live boss got one. */

const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    width,
    height,
});
const MAP = box(0, 0, 400, 400);

/* jsdom lays nothing out: each element gets the box a browser would measure */
const placeAt = (el: Element, b: Box, shown: () => boolean = () => true) => {
    const rect = { ...b, x: b.left, y: b.top, right: b.left + b.width, bottom: b.top + b.height };
    el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
    el.getClientRects = () => (shown() ? ([rect] as unknown as DOMRectList) : ([] as never));
};

/** a pin (or live marker) with its marker and its label; `name` is the label's text */
function pinEl(
    cls: string,
    at: Box,
    name: string,
    extra: { data?: Record<string, string>; tagShown?: (pin: HTMLElement) => boolean } = {},
) {
    const pin = document.createElement('button');
    Object.assign(pin.dataset, extra.data);
    const { tagShown } = extra;
    pin.className = `map-landmark ${cls}`;
    const marker = document.createElement('span');
    const tag = document.createElement('span');
    tag.className = 'landmark-tag';
    tag.textContent = name;
    pin.append(marker, tag);
    placeAt(pin, at);
    placeAt(marker, at);
    placeAt(tag, box(0, 0, 40, 16), tagShown ? () => tagShown(pin) : undefined);
    return pin;
}
const SPOT = box(190, 190, 20, 20);
const sideOf = (pin: HTMLElement) => pin.dataset.labelSide;

describe('MAP-374: a live boss is ranked with the boss pin', () => {
    const rank = (cls: string) => {
        const e = document.createElement('button');
        e.className = cls;
        return labelPriority(e);
    };

    it('comes after a spotlit pin and before an ordinary one', () => {
        expect(rank('map-landmark is-spotlight')).toBeLessThan(rank('map-landmark is-live-boss'));
        expect(rank('map-landmark is-live-boss')).toBeLessThan(rank('map-landmark role-item'));
        expect(rank('map-landmark is-live-boss')).toBe(rank('map-landmark role-boss'));
    });

    it('composes with the done rule (MAP-373): live boss, ordinary pin, done pin, in that order', () => {
        expect(rank('map-landmark is-live-boss')).toBeLessThan(rank('map-landmark role-item'));
        expect(rank('map-landmark role-item')).toBeLessThan(rank('map-landmark role-item is-done'));
        expect(rank('map-landmark is-live-boss')).toBeLessThan(
            rank('map-landmark role-item is-done'),
        );
    });

    it('places a live boss, then an ordinary pin, then a done pin when only two fit', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const done = pinEl('role-item is-done', SPOT, 'Opened');
        const plain = pinEl('role-item', SPOT, 'To Royal Chapel');
        const boss = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra');
        const more = ['A', 'B'].map(n => pinEl('role-item', SPOT, n));
        viewport.append(done, plain, boss, ...more);
        arrangeMapLabels(viewport);
        expect(sideOf(boss)).not.toBe('hidden');
        expect(sideOf(done)).toBe('hidden');
    });
});

describe('MAP-374: labels that compete', () => {
    it('gives a live boss the space before ordinary labels at one spot', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const boss = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra');
        const others = ['To Royal Chapel', 'To Keep', 'A Chest', 'A Key'].map(n =>
            pinEl('role-item', SPOT, n),
        );
        viewport.append(boss, ...others);
        arrangeMapLabels(viewport);
        expect(sideOf(boss)).not.toBe('hidden');
        expect(others.filter(o => sideOf(o) === 'hidden')).toHaveLength(1);
    });

    it('names both of a pair of live bosses, not an ordinary label first', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const a = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra');
        const b = pinEl('kind-enemy is-live-boss', SPOT, 'Gaibon');
        const others = ['To Royal Chapel', 'To Keep', 'A Chest'].map(n =>
            pinEl('role-item', SPOT, n),
        );
        viewport.append(a, b, ...others);
        arrangeMapLabels(viewport);
        expect([sideOf(a), sideOf(b)]).not.toContain('hidden');
        expect(others.filter(o => sideOf(o) === 'hidden').length).toBeGreaterThan(0);
    });
});

describe('MAP-366: the pin keeps its name when no live boss got one', () => {
    /* the pin's label is drawn only once it is let keep its name (the CSS hides it otherwise) */
    const fought = (at: Box, by = 'a') =>
        pinEl('role-boss is-boss-fought', at, 'Slogra and Gaibon', {
            data: { foughtBy: by },
            tagShown: p => 'nameKept' in p.dataset,
        });
    /** a ring of markers round `SPOT`, so a label there has no free side */
    const boxedIn = () => {
        const wall = pinEl('role-item', box(120, 120, 160, 160), 'wall');
        return wall;
    };

    it('shows the pin’s name when its live boss lost the space', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const live = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const pin = fought(box(300, 300, 20, 20));
        viewport.append(boxedIn(), live, pin);
        arrangeMapLabels(viewport);
        expect(sideOf(live)).toBe('hidden');
        expect('nameKept' in pin.dataset).toBe(true);
        expect(sideOf(pin)).not.toBe('hidden');
    });

    it('lets the pin give its name up when its live boss is named', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const live = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const pin = fought(box(300, 300, 20, 20));
        viewport.append(live, pin);
        arrangeMapLabels(viewport);
        expect(sideOf(live)).not.toBe('hidden');
        expect('nameKept' in pin.dataset).toBe(false);
    });

    it('is decided per fight: a named boss elsewhere does not hide this pin’s name', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const lost = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const other = pinEl('kind-enemy is-live-boss', box(40, 340, 20, 20), 'Dracula', {
            data: { actorId: 'b' },
        });
        const pin = fought(box(300, 300, 20, 20));
        viewport.append(boxedIn(), lost, other, pin);
        arrangeMapLabels(viewport);
        expect(sideOf(other)).not.toBe('hidden');
        expect('nameKept' in pin.dataset).toBe(true);
    });

    /* MAP-468: the ordinary labels at the pin's spot took every side; its name still has one */
    it.each([
        [60, 60],
        [200, 60],
        [280, 60],
        [60, 340],
        [200, 340],
        [280, 340],
    ])('MAP-468: at %i,%i the pin’s name takes a side from the ordinary labels', (x, y) => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const live = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', {
            data: { actorId: 'a' },
        });
        const at = box(x, y, 20, 20);
        const pin = fought(at);
        const others = ['one', 'two', 'three', 'four'].map(n => pinEl('role-item', at, n));
        /* the kept pin is first in the DOM: it ranks by its rule, not by where it stands */
        viewport.append(pin, boxedIn(), live, ...others);
        arrangeMapLabels(viewport);
        expect(sideOf(live)).toBe('hidden');
        expect('nameKept' in pin.dataset).toBe(true);
        expect(sideOf(pin)).not.toBe('hidden');
        /* four ordinary labels wanted the four sides: the one that lost is the ordinary one */
        expect(others.filter(o => sideOf(o) === 'hidden')).toHaveLength(1);
    });

    it('MAP-468: with room for every label, none is hidden and the pin keeps its side', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const live = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const pin = fought(box(300, 300, 20, 20));
        const other = pinEl('role-item', box(300, 60, 20, 20), 'one');
        viewport.append(boxedIn(), live, other, pin);
        arrangeMapLabels(viewport);
        expect(sideOf(pin)).toBe('right');
        expect(sideOf(other)).toBe('right');
    });

    it('MAP-468: a live boss’s label is never displaced by a kept name', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const lost = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const at = box(200, 60, 20, 20);
        /* four live bosses of another fight take all four sides of one spot */
        const named = ['b', 'c', 'd', 'e'].map(id =>
            pinEl('kind-enemy is-live-boss', at, `Boss ${id}`, { data: { actorId: id } }),
        );
        const pin = fought(at);
        /* last in the DOM: where a tie would put it first */
        viewport.append(boxedIn(), lost, ...named, pin);
        arrangeMapLabels(viewport);
        expect(named.map(sideOf)).not.toContain('hidden');
        expect('nameKept' in pin.dataset).toBe(true);
    });

    it('MAP-468: a name kept on an earlier run does not decide this run', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, MAP);
        const live = pinEl('kind-enemy is-live-boss', SPOT, 'Slogra', { data: { actorId: 'a' } });
        const pin = fought(box(300, 300, 20, 20));
        pin.dataset.nameKept = '';
        const at = box(300, 300, 20, 20);
        /* the pin's tag is measured as shown (stale), and sides at the spot are all wanted */
        const others = ['one', 'two', 'three', 'four'].map(n => pinEl('role-item', at, n));
        viewport.append(live, pin, ...others);
        arrangeMapLabels(viewport);
        /* the boss is named, so the pin gives its name up, however it stood before */
        expect('nameKept' in pin.dataset).toBe(false);
        expect(others.filter(o => sideOf(o) === 'hidden')).toHaveLength(0);
    });
});
