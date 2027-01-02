import { describe, expect, it } from 'vitest';
import { bodyProblem, settledBody, type BodyMeasure } from '../tools/ui-check-no-game-body.mjs';

/* SHELL-57, 59, 71, 76: the judging of the no-game page's body in tools/ui-check-no-game.mjs, on a
 * made-up measurement (the browser is the demo's) */

const base: BodyMeasure = {
    pcOs: 'other',
    title: 'Ready when you are',
    others: 2,
    connectCards: 1,
    questions: 3,
    open: 1,
    pressed: 'Show Linux Steps',
    launchLines: 2,
};
const windows: BodyMeasure = {
    ...base,
    pcOs: 'windows',
    pressed: 'Show Windows Steps',
    launchLines: 0,
};

describe('bodyProblem', () => {
    it('SHELL-71: passes the Linux steps, the Connect card and the launch line once where the PC says other', () => {
        expect(bodyProblem(base)).toBeNull();
    });

    it('SHELL-59: passes a Windows PC on the Windows steps with no launch line, and a page with no Connect card', () => {
        expect(bodyProblem(windows)).toBeNull();
        expect(bodyProblem({ ...base, connectCards: 0 })).toBeNull();
    });

    it('SHELL-71: fails a launch line shown twice, or missing from the Linux steps', () => {
        expect(bodyProblem({ ...base, launchLines: 3 })).toMatch(/3 launch lines.*not 2/);
        expect(bodyProblem({ ...base, launchLines: 0 })).toMatch(/0 launch lines.*not 2/);
    });

    it('SHELL-71: fails a launch line among the Windows steps', () => {
        expect(bodyProblem({ ...windows, launchLines: 1 })).toMatch(/1 launch lines.*not 0/);
    });

    it('SHELL-76: fails steps that start on the other system than the PC runs', () => {
        expect(bodyProblem({ ...base, pressed: 'Show Windows Steps', launchLines: 0 })).toMatch(
            /SHELL-76/,
        );
        expect(bodyProblem({ ...windows, pressed: 'Show Linux Steps', launchLines: 1 })).toMatch(
            /SHELL-76/,
        );
        expect(bodyProblem({ ...base, pressed: null })).toMatch(/SHELL-76/);
    });

    it('SHELL-57: fails one unknown extra element, two Connect cards, a missing question or another title', () => {
        expect(bodyProblem({ ...base, others: 3 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, connectCards: 2 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, questions: 2 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, title: 'Nothing to show yet' })).toMatch(/SHELL-57/);
    });

    it('SHELL-57: fails two questions open at once, and none open with the setup question asked for', () => {
        expect(bodyProblem({ ...base, open: 2 })).toMatch(/one at a time/);
        expect(bodyProblem({ ...base, open: 0 })).toMatch(/one at a time/);
    });

    it('SHELL-59: fails when the judge could not read the PC’s system, saying the read failed and not that the page is wrong', () => {
        const said = bodyProblem({ ...base, pcOs: null });
        expect(said).toMatch(/this check's own read of \/api\/network failed/);
        expect(said).not.toMatch(/did not say/);
    });

    it.each(['macos', 'Windows', '', undefined])(
        'SHELL-59: fails a system the page does not know (%j), naming it, rather than judging the steps',
        pcOs => {
            const said = bodyProblem({ ...base, pcOs: pcOs as unknown as string });
            expect(said).toMatch(/windows.*other/);
            expect(said).toContain(JSON.stringify(pcOs ?? null));
        },
    );

    it('SHELL-57: fails a missing body', () => {
        expect(bodyProblem({ ...base, others: -1, questions: 0, title: null })).toMatch(/SHELL-57/);
    });

    it.each([0, 1, 3, 4])('SHELL-57: wants exactly 2 other elements, not %i', others => {
        expect(bodyProblem({ ...base, others })).toMatch(/SHELL-57/);
    });
});

/* the page's own read of /api/network lands after the questions, and decides which steps it starts on */
describe('settledBody', () => {
    /** A page whose steps settle on the PC's system `settleAt` ms after the questions; time moves only by sleep. */
    const fake = (settleAt: number, pcOs: string | null) => {
        let now = 0;
        const log: string[] = [];
        return {
            log,
            deps: {
                pcOs,
                waitFor: (what: 'questions') => {
                    log.push(`wait:${what}`);
                    return Promise.resolve();
                },
                sleep: (ms: number) => {
                    log.push(`sleep:${ms}`);
                    now += ms;
                    return Promise.resolve();
                },
                measure: (os: string | null): Promise<BodyMeasure> =>
                    Promise.resolve(
                        now >= settleAt
                            ? { ...windows, pcOs: os }
                            : { ...windows, pcOs: os, pressed: 'Show Linux Steps', launchLines: 1 },
                    ),
            },
        };
    };

    it('SHELL-59: on a Windows PC waits for the questions and a short settle, so the late read of the system is seen', async () => {
        const { deps } = fake(300, 'windows');
        expect(bodyProblem(await settledBody(deps))).toBeNull();
    });

    it('SHELL-59: the settle is under a second, and the questions are waited for first', async () => {
        const { deps, log } = fake(0, 'windows');
        await settledBody(deps);
        expect(log[0]).toBe('wait:questions');
        const slept = log.filter(l => l.startsWith('sleep:')).map(l => Number(l.slice(6)));
        expect(slept.length).toBeGreaterThan(0);
        expect(slept.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1000);
    });

    it('SHELL-59: a page that has not settled by then is judged wrong, not waited for', async () => {
        const { deps } = fake(10_000, 'windows');
        expect(bodyProblem(await settledBody(deps))).toMatch(/SHELL-76/);
    });

    it('SHELL-59: a PC that was not read, or says something unknown, is measured at once with no wait', async () => {
        for (const os of [null, 'macos']) {
            const { deps, log } = fake(0, os);
            await settledBody(deps);
            expect(log).toEqual([]);
        }
    });
});
