import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { NoGameSteps } from './NoGameSteps.js';

describe('NoGameSteps', () => {
    it('SHELL-57: says how to start a game and what happens then, in short steps', () => {
        const r = render(<NoGameSteps lastPlayed={null} />);
        const steps = [...r.container.querySelectorAll('ol li')].map(li => li.textContent);
        expect(steps).toEqual([
            'On your PC, start a game through GameSlate.',
            'Keep this page open: it switches to the game by itself.',
            'The Map then shows where you are, with the other pages beside it.',
        ]);
        expect(r.container.querySelector('main.fm-main')).not.toBeNull();
    });

    it('SHELL-57: names the last game played as a place to start, as text only', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" />);
        expect(r.container.querySelector('ol li')?.textContent).toBe(
            'On your PC, start a game through GameSlate, such as Test Game.',
        );
        /* a title is the plugin's text: shown as written, never read as markup */
        const odd = render(<NoGameSteps lastPlayed="<b>Odd</b> Game" />);
        expect(odd.container.querySelector('ol b')).toBeNull();
        expect(odd.container.querySelector('ol li')?.textContent).toContain('<b>Odd</b> Game');
    });

    it('SHELL-57: gives no steps of its own beyond these, and no link or button', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" />);
        expect(r.container.querySelectorAll('ol li')).toHaveLength(3);
        expect(r.container.querySelector('a, button')).toBeNull();
    });

    describe('SHELL-58: on a Windows PC the first step says to start the game, and that GameSlate asks', () => {
        afterEach(() => vi.unstubAllGlobals());
        const withOs = async (pcOs: string | null, lastPlayed: string | null = null) => {
            vi.stubGlobal(
                'fetch',
                vi.fn(() =>
                    Promise.resolve(
                        pcOs === null
                            ? new Response('{}', { status: 500 })
                            : new Response(
                                  JSON.stringify({
                                      lan: false,
                                      fixed: false,
                                      link: null,
                                      addressLink: null,
                                      secureLink: null,
                                      authority: null,
                                      checkProblem: null,
                                      pcOs,
                                      here: true,
                                      problem: null,
                                  }),
                              ),
                    ),
                ),
            );
            const r = render(<NoGameSteps lastPlayed={lastPlayed} />);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            return r.container.querySelector('ol li')?.textContent;
        };

        it('SHELL-58: windows says start your game and GameSlate asks, never "through GameSlate"', async () => {
            expect(await withOs('windows', 'Test Game')).toBe(
                'On your PC, start your game, such as Test Game, and GameSlate asks to read it.',
            );
            expect(await withOs('windows')).toBe(
                'On your PC, start your game, and GameSlate asks to read it.',
            );
        });

        it('SHELL-58: another OS, an unknown one and a PC that does not answer keep the Linux words', async () => {
            const linux = 'On your PC, start a game through GameSlate.';
            expect(await withOs('other')).toBe(linux);
            expect(await withOs(null)).toBe(linux);
        });
    });
});
