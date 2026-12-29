import { describe, expect, it } from 'vitest';
import { bodyProblem } from '../tools/ui-check-no-game-body.mjs';

/* SHELL-57, SHELL-71: the judging of the no-game page's body in tools/ui-check-no-game.mjs, on a
 * made-up measurement (the browser is the demo's) */

const base = { pcOs: 'other', others: 2, connectCards: 1, launchLines: 1, steps: 3 };

describe('bodyProblem', () => {
    it('SHELL-71: passes the steps, the Connect card and the launch line once where the PC says other', () => {
        expect(bodyProblem(base)).toBeNull();
    });

    it('SHELL-57: passes a Windows PC with no launch line, and no Connect card', () => {
        expect(bodyProblem({ ...base, pcOs: 'windows', launchLines: 0 })).toBeNull();
        expect(bodyProblem({ ...base, connectCards: 0 })).toBeNull();
    });

    it('SHELL-71: fails a launch line shown twice', () => {
        expect(bodyProblem({ ...base, launchLines: 2 })).toMatch(/2 launch lines.*not 1/);
    });

    it('SHELL-71: fails a launch line missing where the PC says other', () => {
        expect(bodyProblem({ ...base, launchLines: 0 })).toMatch(/0 launch lines.*not 1/);
    });

    it('SHELL-71: fails a launch line where the PC says windows', () => {
        expect(bodyProblem({ ...base, pcOs: 'windows' })).toMatch(/1 launch lines.*not 0/);
    });

    it('SHELL-57: fails one unknown extra element, two Connect cards, or a missing step', () => {
        expect(bodyProblem({ ...base, others: 3 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, connectCards: 2 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, steps: 2 })).toMatch(/SHELL-57/);
    });

    it('SHELL-71: fails when the PC did not say its system, rather than guessing', () => {
        expect(bodyProblem({ ...base, pcOs: null })).toMatch(/did not say/);
    });
});
