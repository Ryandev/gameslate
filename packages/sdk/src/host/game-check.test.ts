import { describe, expect, it } from 'vitest';
import { checkGamesOneByOne, INSTALL_CHECK_LIMIT_MS } from './game-check.js';

const LOAD_BUDGET_MS = 3000;

function harness(opts: { games: string[]; problems?: Record<string, string> }) {
    let clock = 0;
    let pagesAnswered = 0;
    const opened: string[] = [];
    const pagesAtOpen: number[] = [];
    return {
        pagesAtOpen,
        opened,
        run: () =>
            checkGamesOneByOne({
                games: opts.games,
                now: () => clock,
                /* a page's request answered while the check gives way */
                yieldToLoop: () => {
                    pagesAnswered += 1;
                    return Promise.resolve();
                },
                openGame: game => {
                    opened.push(game);
                    pagesAtOpen.push(pagesAnswered);
                    clock += LOAD_BUDGET_MS;
                    return opts.problems?.[game] ?? null;
                },
            }),
    };
}

describe('the install check, game by game', () => {
    it('opens every game and passes when none is refused', async () => {
        const h = harness({ games: ['a', 'b', 'c'] });
        expect(await h.run()).toBeNull();
        expect(h.opened).toEqual(['a', 'b', 'c']);
    });

    it('100 games that each take the whole load budget: refused at the one limit, pages answered meanwhile', async () => {
        const games = Array.from({ length: 100 }, (_, i) => `g${i}`);
        const h = harness({ games });
        const refused = await h.run();
        const opened = INSTALL_CHECK_LIMIT_MS / LOAD_BUDGET_MS;
        expect(h.opened).toHaveLength(opened);
        expect(refused).toMatchObject({ game: `g${opened}` });
        expect(refused?.problem).toMatch(/60 seconds/);
        /* a page was answered between every two games opened */
        expect(h.pagesAtOpen).toEqual(Array.from({ length: opened }, (_, i) => i));
    });

    it('a second game that is broken: the answer names it and no third is opened', async () => {
        const h = harness({ games: ['a', 'b', 'c'], problems: { b: 'its code is broken' } });
        expect(await h.run()).toEqual({ game: 'b', problem: 'its code is broken' });
        expect(h.opened).toEqual(['a', 'b']);
    });
});
