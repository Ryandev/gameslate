import { describe, expect, it } from 'vitest';
import { terminaFixture } from '../tools/ui-check-exit-names-fixture.mjs';
import type { Box } from '../packages/web/src/map/label-box.js';
import { placeLabels, type PinLabel } from '../packages/web/src/map/label-place.js';

/*
 * MAP-562: the label pass run on the check's own fixture (tools/ui-check-exit-names-fixture.mjs), in
 * node, on boxes of the sizes the page draws, so the gates' names can be proved without a browser:
 * markers 14 px (a gate) and 11 px (anything else), a name 150 px wide on one line (105 without
 * "Exit to ", 62 on two lines) and 16 px high, an enemy's bar 28 x 8 on its marker.
 */

type Spot = { id: string; x: number; z: number };
const around = (s: Spot, size: number): Box => ({
    left: s.x - size / 2,
    top: s.z - size / 2,
    width: size,
    height: size,
});
const LINE = 16;

function placeGates(w: number, h: number, ring?: Spot[]) {
    const f = terminaFixture(w, h);
    const gates = ring ?? f.gates;
    const gateMarks = gates.map(g => around(g, 14));
    const holeMarks = f.holes.map(e => around(e, 11));
    const enemyMarks = f.enemies.map(e => around(e, 11));
    const bars = f.enemies.map(e => ({ left: e.x - 14, top: e.z - 4, width: 28, height: 8 }));
    const obstacles = [...gateMarks, ...holeMarks, ...enemyMarks];
    const labels: PinLabel[] = gates.map((g, i) => ({
        anchor: gateMarks[i] ?? around(g, 14),
        width: 150,
        height: LINE,
        shortWidth: 105,
        lines: { width: 62, height: LINE * 2 },
        over: enemyMarks,
        overLast: holeMarks,
        avoid: bars,
    }));
    const holes: PinLabel[] = holeMarks.map(m => ({ anchor: m, width: 90, height: LINE }));
    const placed = placeLabels([...labels, ...holes], obstacles, {
        left: 0,
        top: 0,
        width: w,
        height: h,
    });
    return placed.slice(0, gates.length);
}

describe('MAP-562: every gate of the check’s Termina Field gets a name, as measured offline', () => {
    it.each([
        ['phone 390 x 844', 390, 844],
        ['ipad 820 x 1180', 820, 1180],
    ])('%s', (_name, w, h) => {
        const placed = placeGates(w, h);
        expect(placed.map(p => p.side)).not.toContain('hidden');
        expect(placed).toHaveLength(4);
    });

    /* Termina Field's real spacing on a phone: the gates 44 to 88 px apart, a hole beside each */
    it('MAP-563: gates 44 to 88 px apart, a hole beside each and thirty enemies: all four named', () => {
        const ring: Spot[] = [
            { id: 'n', x: 150, z: 300 },
            { id: 'e', x: 232, z: 340 },
            { id: 's', x: 190, z: 384 },
            { id: 'w', x: 108, z: 344 },
        ];
        const placed = placeGates(390, 844, ring);
        expect(placed.map(p => p.side)).not.toContain('hidden');
    });
});
