/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

describe('MAP-559: the stacking an exit that opens a map takes (the reader of #845)', () => {
    const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8');
    const rule = (selector: string) => {
        const at = css.indexOf(`${selector} {`);
        return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
    };

    it('MAP-559: a gate that is also the Next pin keeps the Next pin’s z-index 5, not the gate’s 4', () => {
        const gate = rule(
            '.map-landmark.opens-map:not(.is-done):not(.is-spotlight):not(.is-open-pin):not(.is-next-pin)',
        );
        expect(gate).toMatch(/z-index: 4/);
        expect(rule('.map-landmark.is-next-pin')).toMatch(/z-index: 5/);
        /* every selector of the gate's rule excludes the Next pin, so nothing outranks `.is-next-pin` */
        expect(css).not.toMatch(
            /\.opens-map:not\(\.is-done\):not\(\.is-spotlight\):not\(\.is-open-pin\) \{/,
        );
    });

    it('MAP-559: no boss is raised everywhere: only one whose marker lies over a gate, marked by the pass', () => {
        expect(css).not.toMatch(
            /\.map-landmark\.role-boss,\s*\.map-landmark\.is-live-boss \{\s*z-index/,
        );
        expect(rule('.map-landmark[data-over-exit]')).toMatch(/z-index: 5/);
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [100, 100], { name: 'Exit to Clock Town' });
        const over = pinAt('kind-enemy role-boss', [104, 100], { name: 'Boss' });
        const apart = pinAt('kind-enemy is-live-boss', [300, 300], { name: 'Other boss' });
        viewport.append(gate, over, apart);
        arrangeMapLabels(viewport);
        expect(over.dataset.overExit).toBeDefined();
        expect(apart.dataset.overExit).toBeUndefined();
    });

    /** a bar layer after its pin, a 28 x 8 box at `[x, y]`; shown only once its pin's label is */
    const barFor = (pin: HTMLElement, [x, y]: readonly [number, number]) => {
        const layer = document.createElement('span');
        layer.className = 'enemy-bar-layer';
        placeAt(
            layer,
            box(x - 14, y - 4, 28, 8),
            () => pin.dataset.labelSide !== 'hidden' && pin.dataset.labelSide !== undefined,
        );
        return layer;
    };

    it('MAP-559: a bar shown only by the placement is marked on the same run, as on a first mount', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [100, 100], { name: 'Exit to Clock Town' });
        const enemy = pinAt(ENEMY, [200, 200], { name: 'Enemy' });
        const bar = barFor(enemy, [104, 100]);
        viewport.append(gate, enemy, bar);
        expect(enemy.dataset.labelSide).toBeUndefined();
        arrangeMapLabels(viewport);
        expect(enemy.dataset.labelSide).not.toBe('hidden');
        expect(bar.dataset.underExit).toBeDefined();
    });

    it('MAP-302: a bar that lies over the player as well keeps its place over the player’s arrow', () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [100, 100], { name: 'Exit to Clock Town' });
        const player = document.createElement('div');
        player.className = 'player-pin';
        placeAt(player, box(92, 92, 24, 24));
        const bar = document.createElement('span');
        bar.className = 'enemy-bar-layer';
        placeAt(bar, box(90, 96, 28, 8));
        viewport.append(gate, player, bar);
        arrangeMapLabels(viewport);
        expect(bar.dataset.underExit).toBeUndefined();
    });
});

describe('MAP-563: a gate with no side free for its name tries it on two lines, then over a hole', () => {
    /** a gate in the middle of a map 140 wide, whose name is 150 / 105 / 62 px wide and 16 / 32 px high */
    function gateWithLines() {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 150, 200));
        const gate = pinAt(GATE, [70, 100], { name: 'Exit to West Clock Town', width: 150 });
        const tag = gate.querySelector('.landmark-tag');
        const part = (cls: string, width: number) => {
            const el = document.createElement('span');
            el.className = cls;
            tag?.append(el);
            placeAt(el, box(0, 0, width, 16));
        };
        part('exit-to', 45);
        part('exit-first', 30);
        part('exit-second', 62);
        viewport.append(gate);
        return { viewport, gate };
    }

    it('MAP-563: uses the two-line form where only it fits, and says so', () => {
        const { viewport, gate } = gateWithLines();
        /* chests across the map above and below the gate: only the right side has any room */
        const walls = [72, 128].map(y => {
            const wall = pinAt('role-item', [70, y], { name: 'wall', shown: false });
            placeAt(wall, box(0, y - 10, 150, 20));
            placeAt(wall.firstElementChild ?? wall, box(0, y - 10, 150, 20));
            return wall;
        });
        viewport.append(...walls);
        arrangeMapLabels(viewport);
        /* 105 px does not fit the 150 px map beside the marker, 62 does */
        expect(sideOf(gate)).toBe('right');
        expect(gate.dataset.labelForm).toBe('lines');
    });

    it('MAP-563: the name reads the same on two lines: the halves are in the markup', () => {
        const { gate } = gateWithLines();
        expect(gate.querySelector('.exit-first')).not.toBeNull();
        expect(gate.querySelector('.exit-second')).not.toBeNull();
    });
});

describe('MAP-559, MAP-563: clear of enemies and their bars first, over them only when no side is', () => {
    const gateIn = () => {
        const viewport = document.createElement('div');
        placeAt(viewport, box(0, 0, 400, 400));
        const gate = pinAt(GATE, [200, 200], { name: 'Exit to Clock Town' });
        return { viewport, gate };
    };

    it('MAP-559: takes the left side, clear, rather than the right over an enemy’s marker', () => {
        const { viewport, gate } = gateIn();
        const enemy = pinAt(ENEMY, [230, 200], { name: 'Enemy', shown: false });
        viewport.append(gate, enemy);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('left');
    });

    it('MAP-559: takes a side clear of an enemy’s health bar, rather than the first over one', () => {
        const { viewport, gate } = gateIn();
        const bar = document.createElement('span');
        bar.className = 'enemy-bar-layer';
        placeAt(bar, box(215, 192, 60, 8));
        viewport.append(gate, bar);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('left');
    });

    it('MAP-559: goes over a bar only when every side has one, and then puts the bar under it', () => {
        const { viewport, gate } = gateIn();
        const bars = [
            box(215, 192, 60, 8),
            box(120, 192, 60, 8),
            box(180, 215, 60, 8),
            box(180, 175, 60, 8),
        ].map(b => {
            const bar = document.createElement('span');
            bar.className = 'enemy-bar-layer';
            placeAt(bar, b);
            return bar;
        });
        viewport.append(gate, ...bars);
        arrangeMapLabels(viewport);
        expect(sideOf(gate)).toBe('right');
        placeAt(gate.querySelector('.landmark-tag') ?? gate, box(215, 192, 90, 16));
        arrangeMapLabels(viewport);
        expect(bars[0]?.dataset.underExit).toBeDefined();
    });
});
