import { describe, expect, it } from 'vitest';
import { bodyProblem, settledBody, type BodyMeasure } from '../tools/ui-check-no-game-body.mjs';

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

    it('SHELL-71: fails when the judge could not read the PC’s system, saying the read failed and not that the page is wrong', () => {
        const said = bodyProblem({ ...base, pcOs: null });
        expect(said).toMatch(/this check's own read of \/api\/network failed/);
        expect(said).not.toMatch(/did not say/);
    });

    it.each(['macos', 'Windows', '', undefined])(
        'SHELL-71: fails a system the page does not know (%j), naming it, rather than wanting no line',
        pcOs => {
            const said = bodyProblem({
                ...base,
                pcOs: pcOs as unknown as string,
                launchLines: 0,
            });
            expect(said).toMatch(/windows.*other/);
            expect(said).toContain(JSON.stringify(pcOs ?? null));
        },
    );

    it('SHELL-57: fails a missing body, and no steps in a body of no others', () => {
        expect(bodyProblem({ ...base, others: -1 })).toMatch(/SHELL-57/);
        expect(bodyProblem({ ...base, others: 0, steps: 0 })).toMatch(/SHELL-57/);
    });

    it.each([0, 1, 4, 5])('SHELL-57: wants exactly 2 other elements, not %i', others => {
        expect(bodyProblem({ ...base, others })).toMatch(/SHELL-57/);
    });
});

/* the page's own read of /api/network lands after the steps: a line that appears late must be seen */
describe('settledBody', () => {
    /** A page whose launch line is drawn `lineAt` ms after the steps; time moves only by sleep. */
    const fake = (lineAt: number, pcOs: string | null) => {
        let now = 0;
        const log: string[] = [];
        return {
            log,
            deps: {
                pcOs,
                waitFor: (what: 'steps' | 'line') => {
                    log.push(`wait:${what}`);
                    if (what === 'line') now = Math.max(now, lineAt);
                    return Promise.resolve();
                },
                sleep: (ms: number) => {
                    log.push(`sleep:${ms}`);
                    now += ms;
                    return Promise.resolve();
                },
                measure: (os: string | null): Promise<BodyMeasure> =>
                    Promise.resolve({ ...base, pcOs: os, launchLines: now >= lineAt ? 1 : 0 }),
            },
        };
    };

    it('SHELL-71: on a Windows PC waits for the steps and a short settle, so a stray line drawn late is counted', async () => {
        const { deps } = fake(300, 'windows');
        const got = await settledBody(deps);
        expect(got.launchLines).toBe(1);
        expect(bodyProblem(got)).toMatch(/1 launch lines.*not 0/);
    });

    it('SHELL-71: the settle on a Windows PC is under a second, and nothing waits on a line it should not have', async () => {
        const { deps, log } = fake(10_000, 'windows');
        await settledBody(deps);
        expect(log[0]).toBe('wait:steps');
        expect(log).not.toContain('wait:line');
        const slept = log.filter(l => l.startsWith('sleep:')).map(l => Number(l.slice(6)));
        expect(slept.length).toBeGreaterThan(0);
        expect(slept.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1000);
    });

    it('SHELL-71: where the PC says other it waits for the line itself', async () => {
        const { deps, log } = fake(2000, 'other');
        const got = await settledBody(deps);
        expect(log).toContain('wait:line');
        expect(got.launchLines).toBe(1);
    });

    it('SHELL-71: a PC that was not read, or says something unknown, is measured at once with no wait', async () => {
        for (const os of [null, 'macos']) {
            const { deps, log } = fake(0, os);
            await settledBody(deps);
            expect(log).toEqual([]);
        }
    });
});
