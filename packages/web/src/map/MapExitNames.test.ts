/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { arrangeMapLabels, labelPriority, type Box } from './map-labels.js';

/* MAP-558, MAP-559, MAP-561, MAP-563 (#839): an exit whose tap opens a map is named before the other
 * marks, may lay its name over an ordinary enemy's marker, and tries its shorter name before it is
 * hidden. The fixture is the shape of Termina Field: a ring of four gates, eight holes, thirty enemies. */

const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    width,
    height,
});

/* jsdom lays nothing out: each element gets the box a browser would measure */
const placeAt = (el: Element, b: Box, shown: () => boolean = () => true) => {
    const rect = { ...b, x: b.left, y: b.top, right: b.left + b.width, bottom: b.top + b.height };
    el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
    el.getClientRects = () => (shown() ? ([rect] as unknown as DOMRectList) : ([] as never));
};

/** a pin with its marker (20 px, centred on `[x, y]`) and its label of `width` (40) x 16 px */
function pinAt(
    cls: string,
    [x, y]: readonly [number, number],
    tag: { name: string; width?: number; shown?: boolean },
) {
    const pin = document.createElement('button');
    pin.className = `map-landmark ${cls}`;
    const marker = document.createElement('span');
    const label = document.createElement('span');
    label.className = 'landmark-tag';
    label.textContent = tag.name;
    pin.append(marker, label);
    const at = box(x - 10, y - 10, 20, 20);
    placeAt(pin, at);
    placeAt(marker, at);
    placeAt(label, box(0, 0, tag.width ?? 40, 16), () => tag.shown ?? true);
    return pin;
}
const GATE = 'kind-exit opens-map';
const HOLE = 'kind-exit';
const ENEMY = 'kind-enemy';
const sideOf = (pin: HTMLElement) => pin.dataset.labelSide;

describe('MAP-558: an exit that opens a map is ranked before the other marks', () => {
    const rank = (cls: string) => {
        const e = document.createElement('button');
        e.className = `map-landmark ${cls}`;
        return labelPriority(e);
    };

    it('comes after Next, a spotlit pin and a boss, and before an exit that opens nothing or a chest', () => {
        const gate = rank(GATE);
        expect(rank('is-next-pin')).toBeLessThan(gate);
        expect(rank('is-spotlight')).toBeLessThan(gate);
        expect(rank('role-boss')).toBeLessThan(gate);
        expect(rank('kind-enemy is-live-boss')).toBeLessThan(gate);
        expect(gate).toBeLessThan(rank(HOLE));
        expect(gate).toBeLessThan(rank('role-item'));
    });

    it('a done gate keeps the rank of a done pin (MAP-373)', () => {
        expect(rank(`${GATE} is-done`)).toBe(rank('role-item is-done'));
    });
});

/** the four gates of the ring, each in a corner of a 390 x 844 phone, with the holes beside them */
function termina() {
    const viewport = document.createElement('div');
    placeAt(viewport, box(0, 0, 390, 844));
    const gates = [
        pinAt(GATE, [100, 200], { name: 'Exit to North Clock Town', width: 90 }),
        pinAt(GATE, [290, 400], { name: 'Exit to East Clock Town', width: 90 }),
        pinAt(GATE, [100, 600], { name: 'Exit to South Clock Town', width: 90 }),
        pinAt(GATE, [290, 700], { name: 'Exit to West Clock Town', width: 90 }),
    ];
    const at = (n: number) => gates[n % 4];
    /* eight holes stand on the gates' points: with every side taken, whoever is placed first wins */
    const holes = Array.from({ length: 8 }, (_, i) => {
        const g = at(i)?.getBoundingClientRect();
        return pinAt(HOLE, [(g?.left ?? 0) + 10, (g?.top ?? 0) + 10], {
            name: 'Hole to a grotto',
            width: 90,
        });
    });
    /* thirty enemies: four round each gate, on the four sides a name could take, the rest apart */
    const enemies: HTMLElement[] = [];
    for (const g of gates) {
        const r = g.getBoundingClientRect();
        const [cx, cy] = [r.left + 10, r.top + 10];
        for (const [dx, dy] of [
            [60, 0],
            [-60, 0],
            [0, 20],
            [0, -20],
        ] as const)
            enemies.push(pinAt(ENEMY, [cx + dx, cy + dy], { name: 'Enemy', shown: false }));
    }
    while (enemies.length < 30)
        enemies.push(pinAt(ENEMY, [20 + enemies.length * 10, 30], { name: 'Enemy', shown: false }));
    viewport.append(...holes, ...gates, ...enemies);
    return { viewport, gates, holes, enemies };
}

describe('MAP-558, MAP-559, MAP-563: a map shaped like Termina Field', () => {
    it('names all four gates, though eight holes and thirty enemies stand over them', () => {
        const { viewport, gates } = termina();
        arrangeMapLabels(viewport);
        expect(gates.map(sideOf).filter(s => s === 'hidden' || s === undefined)).toEqual([]);
    });

    it('names a gate before a hole where one point has room for four names only', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const holes = Array.from({ length: 4 }, () => pinAt(HOLE, [200, 200], { name: 'Hole' }));
        const gate = pinAt(GATE, [200, 200], { name: 'Exit to Clock Town' });
        viewport.append(gate, ...holes);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).not.toBe('hidden');
        expect(holes.filter(h => sideOf(h) === 'hidden')).toHaveLength(1);
    });

    it('lays a gate’s name over an ordinary enemy’s marker, not over a chest', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [200, 200], { name: 'Exit to Clock Town' });
        const around = [
            [235, 200],
            [165, 200],
            [200, 220],
            [200, 180],
        ] as const;
        const enemies = around.map(([x, y]) =>
            pinAt(ENEMY, [x, y], { name: 'Enemy', shown: false }),
        );
        viewport.append(gate, ...enemies);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).not.toBe('hidden');

        const chest = document.createElement('div');
        placeAt(chest, box(0, 0, 400, 400));
        const gate2 = pinAt(GATE, [200, 200], { name: 'Exit to Clock Town' });
        const chests = around.map(([x, y]) =>
            pinAt('role-item', [x, y], { name: 'Chest', shown: false }),
        );
        chest.append(gate2, ...chests);
        arrangeMapLabels(chest);
        expect(sideOf(gate2)).toBe('hidden');
    });
});

describe('MAP-559: a health bar that lies over an exit that opens a map goes under it', () => {
    /** an enemy's bar layer, after its pin, 28 x 8 px with its centre at `[x, y]` */
    const barAt = ([x, y]: readonly [number, number]) => {
        const layer = document.createElement('span');
        layer.className = 'enemy-bar-layer';
        placeAt(layer, box(x - 14, y - 4, 28, 8));
        return layer;
    };

    it('marks the bar over a gate, and leaves a bar over any other pin or none', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [100, 100], { name: 'Exit to Clock Town' });
        const chest = pinAt('role-item', [300, 100], { name: 'Chest' });
        const [over, onChest, apart] = [barAt([104, 100]), barAt([300, 100]), barAt([200, 300])];
        viewport.append(gate, chest, over, onChest, apart);
        arrangeMapLabels(viewport);
        expect(over.dataset.underExit).toBeDefined();
        expect(onChest.dataset.underExit).toBeUndefined();
        expect(apart.dataset.underExit).toBeUndefined();
    });

    it('unmarks a bar the next run finds clear of the gate', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [100, 100], { name: 'Exit to Clock Town' });
        const bar = barAt([104, 100]);
        viewport.append(gate, bar);
        arrangeMapLabels(viewport);
        placeAt(bar, box(300, 300, 28, 8));
        arrangeMapLabels(viewport);
        expect(bar.dataset.underExit).toBeUndefined();
    });
});

describe('MAP-561: a shorter name is tried before the name is hidden', () => {
    /** a gate whose name is 90 px wide, 50 px without "Exit to ", in a map 140 px wide, boxed above and below */
    function narrow(tight: number) {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, tight, 200));
        const gate = pinAt(GATE, [tight / 2, 100], { name: 'Exit to Clock Town', width: 90 });
        const to = document.createElement('span');
        to.className = 'exit-to';
        gate.querySelector('.landmark-tag')?.prepend(to);
        placeAt(to, box(0, 0, 40, 16));
        const wall = (y: number) =>
            pinAt('role-item', [tight / 2, y], { name: 'wall', shown: false });
        /* markers across the map above and below the gate, so only a side has room */
        const above = wall(70);
        const below = wall(130);
        for (const w of [above, below]) placeAt(w, box(0, w === above ? 60 : 120, tight, 20));
        for (const w of [above, below])
            placeAt(w.firstElementChild ?? w, w.getBoundingClientRect());
        viewport.append(gate, above, below);
        return { viewport, gate };
    }

    it('uses the short form where only it fits, and says so', () => {
        const { viewport, gate } = narrow(140);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('right');
        expect(gate.dataset.labelForm).toBe('short');
    });

    it('keeps the whole name where it fits', () => {
        const { viewport, gate } = narrow(300);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).not.toBe('hidden');
        expect(gate.dataset.labelForm).toBeUndefined();
    });

    it('hides the name where even the short one has no room', () => {
        const { viewport, gate } = narrow(90);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('hidden');
        expect(gate.dataset.labelForm).toBeUndefined();
    });

    it('a name with no "Exit to " has no short form', () => {
        const { viewport, gate } = narrow(140);
        gate.querySelector('.exit-to')?.remove();
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('hidden');
    });
});
