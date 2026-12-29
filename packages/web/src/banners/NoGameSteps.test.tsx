import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { NoGameSteps } from './NoGameSteps.js';

describe('NoGameSteps', () => {
    it('SHELL-57: says how to start a game and what happens then, in short steps', () => {
        const r = render(<NoGameSteps lastPlayed={null} pairing={undefined} away={1} />);
        const steps = [...r.container.querySelectorAll('ol li')].map(li => li.textContent);
        expect(steps).toEqual([
            'On your PC, start a game through GameSlate.',
            'Keep this page open: it switches to the game by itself.',
            'The Map then shows where you are, with the other pages beside it.',
        ]);
        expect(r.container.querySelector('main.fm-main')).not.toBeNull();
    });

    it('SHELL-57: names the last game played as a place to start, as text only', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" pairing={undefined} away={1} />);
        expect(r.container.querySelector('ol li')?.textContent).toBe(
            'On your PC, start a game through GameSlate, such as Test Game.',
        );
        /* a title is the plugin's text: shown as written, never read as markup */
        const odd = render(
            <NoGameSteps lastPlayed="<b>Odd</b> Game" pairing={undefined} away={1} />,
        );
        expect(odd.container.querySelector('ol b')).toBeNull();
        expect(odd.container.querySelector('ol li')?.textContent).toContain('<b>Odd</b> Game');
    });

    it('SHELL-57: gives no steps of its own beyond these, and no link or button', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" pairing={undefined} away={1} />);
        expect(r.container.querySelectorAll('ol li')).toHaveLength(3);
        expect(r.container.querySelector('a, button')).toBeNull();
    });

    describe('SHELL-58: on a Windows PC that lists Windows games the first step says what is true there', () => {
        afterEach(() => vi.unstubAllGlobals());
        const answer = (pcOs: string, windowsGames: boolean) =>
            new Response(
                JSON.stringify({
                    lan: false,
                    fixed: false,
                    link: null,
                    pcOs,
                    windowsGames,
                    here: true,
                    problem: null,
                }),
            );
        const withOs = async (
            reply: Response | null,
            lastPlayed: string | null = null,
            props: { live?: boolean; asked?: boolean; running?: boolean } = {},
        ) => {
            const fetchMock = vi.fn(() =>
                Promise.resolve(reply ?? new Response('{}', { status: 500 })),
            );
            vi.stubGlobal('fetch', fetchMock);
            const r = render(<NoGameSteps lastPlayed={lastPlayed} {...props} />);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            return { first: r.container.querySelector('ol li')?.textContent, r, fetchMock };
        };
        const linux = 'On your PC, start a game through GameSlate.';

        it('SHELL-58: says "start a game GameSlate supports" and that it asks the first time, never "through GameSlate"', async () => {
            expect((await withOs(answer('windows', true), 'Test Game')).first).toBe(
                'On your PC, start a game GameSlate supports, such as Test Game. The first time, it asks to read it.',
            );
            expect((await withOs(answer('windows', true))).first).toBe(
                'On your PC, start a game GameSlate supports. The first time, it asks to read it.',
            );
        });

        it('SHELL-58: a Windows PC whose list holds no game, another system and a PC that does not answer keep the Linux words', async () => {
            expect((await withOs(answer('other', true))).first).toBe(linux);
            expect((await withOs(null)).first).toBe(linux);
        });

        it('FIRSTRUN-31: a Windows PC with no Windows program listed says what works there, not "through GameSlate"', async () => {
            const { first } = await withOs(answer('windows', false), 'Test Game');
            expect(first).toBe(
                'Start a PlayStation game in RetroArch or DuckStation. The first time, GameSlate asks to read it.',
            );
            expect((await withOs(answer('windows', true))).first).toContain('GameSlate supports');
        });

        it('SHELL-71: a PC that says it is not Windows shows the Steam launch line, and Copy writes it on a tap alone', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            const { r } = await withOs(answer('other', false));
            expect(r.container.querySelector('.no-game-steps-launch')?.textContent).toContain(
                "In Steam, set the game's launch options to ~/.local/bin/gameslate run -- %command%",
            );
            expect(writeText).not.toHaveBeenCalled();
            act(() => r.click(r.button('Copy')));
            await act(async () => {});
            expect(writeText).toHaveBeenCalledWith('~/.local/bin/gameslate run -- %command%');
        });

        it('SHELL-71: the line is one direct child of the body marked data-launch-line, which tools/ui-check-no-game-body.mjs counts apart', async () => {
            const { r } = await withOs(answer('other', false));
            const marked = r.container.querySelectorAll('.no-game-steps > [data-launch-line]');
            expect(marked).toHaveLength(1);
            expect(marked[0]?.className).toBe('no-game-steps-launch');
        });

        it('SHELL-71: where the browser has no clipboard (a phone at http://<ip>) or refuses the write, Copy does nothing and the line stays to select', async () => {
            for (const nav of [
                {},
                { clipboard: { writeText: () => Promise.reject(new Error('no')) } },
            ]) {
                vi.stubGlobal('navigator', nav);
                const { r } = await withOs(answer('other', false));
                const errors: unknown[] = [];
                const onError = (event: ErrorEvent) => {
                    event.preventDefault();
                    errors.push(event.error);
                };
                window.addEventListener('error', onError);
                act(() => r.click(r.button('Copy')));
                await act(async () => {});
                window.removeEventListener('error', onError);
                expect(errors).toEqual([]);
                expect(r.container.textContent).toContain(
                    '~/.local/bin/gameslate run -- %command%',
                );
                expect(r.container.textContent).not.toContain('Copied');
            }
        });

        it('SHELL-71: Copy says Copied after a write and the 44 px rule is held on its class', async () => {
            vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
            const { r } = await withOs(answer('other', false));
            act(() => r.click(r.button('Copy')));
            await act(async () => {});
            expect(r.container.textContent).toContain('Copied');
            const css = readFileSync(join(process.cwd(), 'packages/web/src/styles.css'), 'utf8');
            expect(css).toMatch(
                /\.no-game-steps-launch \.no-game-steps-copy \{\s*min-height: 44px;/,
            );
        });

        it('SHELL-71: a Windows PC, and a PC that has not answered, show no launch line', async () => {
            for (const reply of [answer('windows', true), answer('windows', false), null]) {
                const { r } = await withOs(reply);
                expect(r.container.textContent).not.toContain('%command%');
                expect(r.container.querySelector('.no-game-steps-launch')).toBeNull();
            }
        });

        it('SHELL-59: the PC is asked again when the link goes live, not only once', async () => {
            const { r, fetchMock } = await withOs(null, null, { live: false });
            expect(fetchMock).not.toHaveBeenCalled();
            fetchMock.mockImplementation(() => Promise.resolve(answer('windows', true)));
            r.rerender(<NoGameSteps lastPlayed={null} live />);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(r.container.querySelector('ol li')?.textContent).toContain('GameSlate supports');
        });

        it('FIRSTRUN-27: with a game running that is not read (Never, or blocked) the steps are not drawn', async () => {
            const { r } = await withOs(null, null, { running: true });
            expect(r.container.querySelector('ol')).toBeNull();
            expect(r.container.textContent).not.toMatch(/start a game/);
        });

        it('SHELL-60: with a game running that waits for an answer the steps are not drawn', async () => {
            const { r } = await withOs(null, null, { asked: true });
            expect(r.container.querySelector('ol')).toBeNull();
            expect(r.container.textContent).toBe('');
        });
    });
});
