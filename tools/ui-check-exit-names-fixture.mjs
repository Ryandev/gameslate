/*
 * The map of tools/ui-check-exit-names.mjs, as numbers: where its gates, holes and enemies are on a
 * map `w` x `h` (the shape of Termina Field in Majora's Mask). One module for the browser check and
 * for tests/ui-check-exit-names-layout.test.ts, which runs the label placement on the same numbers
 * without a browser (docs/specs/map.md, MAP-562).
 */

export const GATE_PLACES = ['North', 'East', 'South', 'West'];

/** The ring of four gates, two holes beside each, and thirty enemies: three over each gate's marker and one
 * whose bar lies over it, the rest apart. Each is `{ id, label, x, z }`. */
export function terminaFixture(w, h) {
    const [cx, cy, r] = [w / 2, h / 2, Math.min(w, h) * 0.38];
    const at = [
        [cx, cy - r],
        [cx + r, cy],
        [cx, cy + r],
        [cx - r, cy],
    ];
    const gates = GATE_PLACES.map((place, i) => ({
        id: `gate${i}`,
        label: `Exit to ${place} Clock Town`,
        place: place.toLowerCase(),
        x: at[i][0],
        z: at[i][1],
    }));
    /* two holes beside each gate: they open nothing, and they take the gate's sides */
    const holes = at.flatMap(([x, z], i) => [
        { id: `holeA${i}`, label: 'Hole to a grotto', x: x + 30, z: z + 6 },
        { id: `holeB${i}`, label: 'Hole to a grotto', x: x - 30, z: z - 6 },
    ]);
    const near = at.flatMap(([x, z], i) =>
        [
            [-7, 3],
            [6, -4],
            [0, 9],
            [0, -13],
        ].map(([dx, dz], j) => ({ id: `e${i}${j}`, x: x + dx, z: z + dz })),
    );
    const apart = Array.from({ length: 30 - near.length }, (_, k) => ({
        id: `a${k}`,
        x: 24 + ((k * 53) % (w - 48)),
        z: 24 + ((k * 97) % (h - 48)),
    }));
    const enemies = [...near, ...apart].map(e => ({ ...e, label: `Enemy ${e.id}` }));
    return { gates, holes, enemies };
}
