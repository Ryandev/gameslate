import { describe, expect, it } from 'vitest';
import {
    ENEMIES_EXPECTED,
    exitProblems,
    GATES_EXPECTED,
    HOLES_EXPECTED,
    type Gate,
    type Termina,
} from '../tools/ui-check-exit-names-judge.mjs';

/* MAP-562: the judge of tools/ui-check-exit-names.mjs fails, on made-up measurements, where a gate is
 * unnamed, buried under an enemy or its bar, or does not open its place. */

const gate = (n: number, over: Partial<Gate> = {}): Gate => ({
    name: `Exit to Town ${n}`,
    expects: `town${n}`,
    named: true,
    z: 4,
    zOver: 3,
    opened: `town${n}`,
    ...over,
});
const map = (
    gates: Gate[] = [0, 1, 2, 3].map(n => gate(n)),
    over: Partial<Termina> = {},
): Termina => ({
    gates,
    holes: { total: HOLES_EXPECTED, named: 3 },
    enemies: ENEMIES_EXPECTED,
    ...over,
});

describe('MAP-562: the Termina Field check', () => {
    it('passes a map where all four gates are named, over the enemies and bars, and open their place', () => {
        expect(GATES_EXPECTED).toBe(4);
        expect(exitProblems('phone', map())).toEqual([]);
    });

    it('a gate with no name fails, and says which', () => {
        const problems = exitProblems(
            'phone',
            map([0, 1, 2, 3].map(n => gate(n, n === 2 ? { named: false } : {}))),
        );
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('Exit to Town 2');
        expect(problems[0]).toContain('no name');
    });

    it('a gate under an enemy or its bar (the same z, or lower) fails', () => {
        for (const zOver of [4, 6]) {
            const problems = exitProblems(
                'ipad',
                map([0, 1, 2, 3].map(n => gate(n, n === 0 ? { zOver } : {}))),
            );
            expect(problems).toHaveLength(1);
            expect(problems[0]).toContain('under an enemy');
        }
    });

    it('a gate nothing overlaps has nothing over it', () => {
        expect(exitProblems('phone', map([0, 1, 2, 3].map(n => gate(n, { zOver: null }))))).toEqual(
            [],
        );
    });

    it('a tap that opens another place, or none, fails', () => {
        for (const opened of ['town9', null]) {
            const problems = exitProblems(
                'phone',
                map([0, 1, 2, 3].map(n => gate(n, n === 1 ? { opened } : {}))),
            );
            expect(problems).toHaveLength(1);
            expect(problems[0]).toContain('opened');
        }
    });

    it('a map without the crowd fails: too few gates, holes or enemies', () => {
        expect(exitProblems('phone', map([gate(0)]))).toHaveLength(1);
        expect(
            exitProblems('phone', map(undefined, { holes: { total: 2, named: 2 } })),
        ).toHaveLength(1);
        expect(exitProblems('phone', map(undefined, { enemies: 3 }))).toHaveLength(1);
    });
});
