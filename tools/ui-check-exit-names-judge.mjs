/*
 * The verdict of tools/ui-check-exit-names.mjs (docs/specs/map.md, MAP-559, MAP-562), apart from the
 * browser so a test can feed it made-up measurements and see it fail. What is measured, per gate
 * (an exit whose tap opens a map): whether its name is drawn, how high it is stacked beside the
 * ordinary enemies and health bars that lie over it, and the place a tap on it opened.
 */

/** @typedef {{ name: string, expects: string, named: boolean, z: number, zOver: number | null, opened: string | null }} Gate */
/** @typedef {{ gates: Gate[], holes: { total: number, named: number }, enemies: number }} Termina */

export const GATES_EXPECTED = 4;
export const HOLES_EXPECTED = 8;
export const ENEMIES_EXPECTED = 30;

/**
 * What is wrong with a map shaped like Termina Field, as measured at one screen size: the problems,
 * none when it is as MAP-562 says. A fixture that is not the shape is itself a problem, or the check
 * would pass on a map without the crowd.
 * @param {string} label  the screen size, for the message
 * @param {Termina} m
 * @returns {string[]}
 */
export function exitProblems(label, m) {
    const out = [];
    if (m.gates.length !== GATES_EXPECTED)
        out.push(`${label}: ${m.gates.length} gates were drawn, not ${GATES_EXPECTED}`);
    if (m.holes.total !== HOLES_EXPECTED)
        out.push(`${label}: ${m.holes.total} holes were drawn, not ${HOLES_EXPECTED}`);
    if (m.enemies !== ENEMIES_EXPECTED)
        out.push(`${label}: ${m.enemies} enemies were drawn, not ${ENEMIES_EXPECTED}`);
    for (const g of m.gates) {
        if (!g.named) out.push(`${label}: the gate "${g.name}" has no name drawn (MAP-558)`);
        if (g.zOver !== null && g.zOver >= g.z)
            out.push(
                `${label}: the gate "${g.name}" (z ${g.z}) is under an enemy or its bar (z ${g.zOver}) (MAP-559)`,
            );
        if (g.opened !== g.expects)
            out.push(
                `${label}: a tap on the gate "${g.name}" opened ${JSON.stringify(g.opened)}, not ${JSON.stringify(g.expects)} (MAP-559)`,
            );
    }
    return out;
}
