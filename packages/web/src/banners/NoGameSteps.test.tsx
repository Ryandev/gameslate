import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { guardNotNull } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { DISCORD_URL, GAMES_LIST_URL } from '../settings/appConfig.js';
import { IconWrench } from '../icons.js';
import { NoGameSteps } from './NoGameSteps.js';

/* the declarations of the rule whose selector list is exactly `selector` in styles.css */
const stylesCss = () => readFileSync(join(process.cwd(), 'packages/web/src/styles.css'), 'utf8');
function ruleOf(selector: string): string {
    const css = stylesCss().replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(
        m => (m[1] ?? '').replace(/\s+/g, ' ').trim() === selector,
    );
    if (!rule) throw new Error(`no rule for ${selector}`);
    return rule[2] ?? '';
}

const QUESTIONS = [
    'Is my game supported?',
    'How do I set up Mabel with my game?',
    'Still stuck?',
] as const;
const LINE = '~/.local/bin/mabel run -- %command%';
const OUTSIDE = '~/.local/bin/mabel run --';
const NOTHING = 'Nothing to set up';
const EMULATORS =
    'Start a PlayStation game in RetroArch or DuckStation. The first time, Mabel asks to read it.';

const network = (pcOs: string, windowsGames: boolean) =>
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

type Props = Parameters<typeof NoGameSteps>[0];

/* the page as a browser has it (attached, so focus is real), the PC answering as told; null is an
 * answer that never comes, and `/api/problems` answers an empty list */
async function page(reply: Response | null, props: Props = {}) {
    const fetchMock = vi.fn((url: string) =>
        Promise.resolve(
            url === '/api/problems'
                ? new Response(JSON.stringify({ coreVersion: '2.3.0', os: 'linux', problems: [] }))
                : (reply ?? new Response('{}', { status: 500 })),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = render(<NoGameSteps {...props} />, { attached: true });
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    const open = (question: (typeof QUESTIONS)[number]) => r.click(r.button(question));
    const shown = () => r.container.querySelector('.no-game-q-body')?.textContent ?? null;
    return { r, fetchMock, open, shown };
}

/* a side of the switch: its radio button, and the one that is chosen */
type Drawn = Awaited<ReturnType<typeof page>>['r'];
function side(drawn: Drawn, name: string): HTMLInputElement {
    const label = [...drawn.container.querySelectorAll('.choice-rows-switch label')].find(
        each => each.textContent === name,
    );
    const input = label?.querySelector('input');
    guardNotNull(input, `no side ${name}`);
    return input;
}
const chosenSide = (drawn: Drawn) =>
    drawn.container.querySelector('.choice-rows-switch input:checked')?.closest('label')
        ?.textContent;

afterEach(() => vi.unstubAllGlobals());

describe('NoGameSteps: the page while no game runs', () => {
    it('SHELL-12, SHELL-57: says it is ready, with no word PC, and holds three questions and nothing else', async () => {
        const { r } = await page(null);
        expect(r.container.querySelector('main.fm-main')).not.toBeNull();
        expect(r.container.querySelector('h2')?.textContent).toBe('Ready when you are');
        expect(r.container.querySelector('.no-game-sub')?.textContent).toBe(
            "Start a game and it'll appear here.",
        );
        expect(r.text()).not.toMatch(/\bPC\b/);
        expect(r.container.querySelector('.no-game-mark')?.getAttribute('aria-hidden')).toBe(
            'true',
        );
        expect([...r.container.querySelectorAll('button')].map(b => b.textContent)).toEqual([
            ...QUESTIONS,
        ]);
        expect(r.container.querySelector('a, ol, input')).toBeNull();
    });

    it('SHELL-83: on a Linux PC it says to start the game through Mabel', async () => {
        const sub = (drawn: Awaited<ReturnType<typeof page>>) =>
            drawn.r.container.querySelector('.no-game-sub')?.textContent;
        const linux = sub(await page(network('other', true)));
        expect(linux).toBe("On Linux, start your game through Mabel and it'll appear here.");
        expect(linux).not.toMatch(/\bPC\b/);
        expect(sub(await page(network('windows', true)))).toBe(
            "Start a game and it'll appear here.",
        );
    });

    it('SHELL-57: every question is closed at first and says so, and opens in place on a tap', async () => {
        const { r, open } = await page(null);
        for (const q of QUESTIONS) {
            expect(r.button(q)?.getAttribute('aria-expanded')).toBe('false');
            expect(r.button(q)?.hasAttribute('aria-controls')).toBe(false);
        }
        expect(r.container.querySelector('.no-game-q-body')).toBeNull();
        open('Still stuck?');
        const stuck = r.button('Still stuck?');
        expect(stuck?.getAttribute('aria-expanded')).toBe('true');
        /* the answer is under its own question, and the button names it */
        const body = r.container.querySelector('.no-game-q-body');
        expect(body?.id).toBe(stuck?.getAttribute('aria-controls'));
        expect(stuck?.closest('.no-game-q')?.contains(body ?? null)).toBe(true);
    });

    it('SHELL-57: one question is open at a time, and a second tap closes it', async () => {
        const { r, open } = await page(null);
        open('Is my game supported?');
        open('Still stuck?');
        expect(r.button('Is my game supported?')?.getAttribute('aria-expanded')).toBe('false');
        expect(r.button('Still stuck?')?.getAttribute('aria-expanded')).toBe('true');
        expect(r.container.querySelectorAll('.no-game-q-body')).toHaveLength(1);
        open('Still stuck?');
        expect(r.container.querySelector('.no-game-q-body')).toBeNull();
        expect(r.button('Still stuck?')?.getAttribute('aria-expanded')).toBe('false');
    });

    it('SHELL-57: the page keeps the keyboard: a question stays focused when it opens', async () => {
        const { r } = await page(null);
        const q = r.button('Is my game supported?');
        q?.focus();
        r.click(q);
        expect(document.activeElement).toBe(q);
    });

    it('SHELL-57: only what opens the browser is a link, every one in a new tab with no opener or referrer', async () => {
        const { r, open } = await page(null);
        for (const q of QUESTIONS) {
            open(q);
            for (const a of r.container.querySelectorAll('a')) {
                expect(a.getAttribute('target')).toBe('_blank');
                expect(a.getAttribute('rel')).toBe('noopener noreferrer');
                expect(a.href).toMatch(/^https:\/\//);
            }
        }
    });

    it('SHELL-77: the games question says where the list is and links to it, with no list of its own', async () => {
        const { r, open } = await page(null);
        open('Is my game supported?');
        expect(r.container.querySelector('.no-game-q-body')?.textContent).toBe(
            'New games are always being added. For the full list, please check the online games list:playwithmabel.com/#games',
        );
        const links = [...r.container.querySelectorAll('a')];
        expect(links.map(a => a.getAttribute('href'))).toEqual([GAMES_LIST_URL]);
        expect(links[0]?.textContent).toBe('playwithmabel.com/#games');
        expect(r.container.querySelector('input, ul, li, [role="search"]')).toBeNull();
    });

    it('SHELL-78: the stuck question asks for the game and how it is started, and offers two buttons', async () => {
        const { r, open } = await page(null);
        open('Still stuck?');
        expect(r.container.querySelector('.no-game-q-body p')?.textContent).toBe(
            'Tell us which game it is and how you start it.',
        );
        const actions = [...r.container.querySelectorAll('.no-game-action')];
        expect(actions.map(a => a.textContent)).toEqual(['Ask on Discord', 'Report a problem']);
        const discord = r.container.querySelector('a.no-game-action');
        expect(discord?.getAttribute('href')).toBe(DISCORD_URL);
        expect(discord?.getAttribute('target')).toBe('_blank');
        expect(discord?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('SHELL-78: Report a problem opens the sheet Settings has, which sends nothing by itself, and closes again', async () => {
        const { r, open, fetchMock } = await page(null);
        open('Still stuck?');
        expect(fetchMock.mock.calls.map(c => c[0])).not.toContain('/api/problems');
        r.click(r.button('Report a problem'));
        await act(async () => {});
        const sheet = r.container.querySelector('[role="dialog"][aria-label="Report a problem"]');
        expect(sheet).not.toBeNull();
        expect(sheet?.querySelector('textarea.problem-text')).not.toBeNull();
        /* the list was read, and nothing was posted */
        expect(fetchMock.mock.calls.filter(c => c[0] === '/api/problems')).toHaveLength(1);
        expect(fetchMock.mock.calls.some(c => c[0] === '/api/problems/reported')).toBe(false);
        r.click(r.container.querySelector<HTMLButtonElement>('[aria-label="Close"]') ?? undefined);
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    describe('SHELL-76: the switch between the two systems', () => {
        it('SHELL-76: is a named choice of Windows and Linux in that order, the one lit being the one whose steps are shown', async () => {
            const drawn = await page(network('other', false));
            drawn.open('How do I set up Mabel with my game?');
            const group = drawn.r.container.querySelector('fieldset.choice-rows-switch');
            expect(group?.querySelector('legend')?.textContent).toBe('Show the steps for');
            const sides = () =>
                [...drawn.r.container.querySelectorAll('.choice-rows-switch label')].map(label => [
                    label.textContent,
                    label.classList.contains('is-chosen'),
                    label.querySelector<HTMLInputElement>('input[type="radio"]')?.checked,
                ]);
            expect(sides()).toEqual([
                ['Windows', false, false],
                ['Linux', true, true],
            ]);
            expect(drawn.shown()).toContain('From Steam');
            drawn.r.click(side(drawn.r, 'Windows'));
            expect(sides()).toEqual([
                ['Windows', true, true],
                ['Linux', false, false],
            ]);
            expect(drawn.shown()).toContain('Nothing to set up');
            expect(drawn.r.text()).not.toContain('Show Windows Steps');
        });

        it.each([
            ['ArrowLeft', 'Linux', 'Windows'],
            ['ArrowRight', 'Windows', 'Linux'],
            ['Enter', 'Windows', 'Windows'],
        ])('SHELL-76: %s on %s shows the steps for %s', async (key, from, to) => {
            const drawn = await page(network('other', false));
            drawn.open('How do I set up Mabel with my game?');
            /* an arrow starts from the chosen side; Enter chooses the side the focus was moved to */
            if (key !== 'Enter') drawn.r.click(side(drawn.r, from));
            const at = side(drawn.r, from);
            act(() => {
                at.focus();
                at.dispatchEvent(
                    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
                );
            });
            expect(chosenSide(drawn.r)).toBe(to);
            expect(document.activeElement).toBe(side(drawn.r, to));
        });
    });

    describe('SHELL-57: the page is drawn as approved (#1317)', () => {
        it('SHELL-57: the question icons and the games link are in the accent text colour, the gold of the approved picture', () => {
            expect(ruleOf('.no-game-q-icon')).toContain('color: var(--accent-text)');
            const link = ruleOf('.no-game-link');
            expect(link).toContain('color: var(--accent-text)');
            expect(link).toContain('text-decoration: underline');
        });

        it('SHELL-57: the arrow of a link that opens the browser stays with its last letters, whole', async () => {
            const { r, open } = await page(null);
            open('Is my game supported?');
            const arrow = r.container.querySelector('a.no-game-link svg');
            expect(arrow?.parentElement?.className).toBe('no-game-run');
            expect(arrow?.parentElement?.textContent).toBe('ames');
            expect(ruleOf('.no-game-q-body .no-game-run')).toContain('white-space: nowrap');
        });

        it('SHELL-81: a button that opens the browser keeps its words whole, with the arrow after them', async () => {
            const { r, open } = await page(network('other', false));
            open('Still stuck?');
            const words = r.container.querySelector('a.no-game-action .no-game-run');
            expect(words?.firstChild?.textContent).toBe('Ask on Discord');
            expect(words?.lastElementChild?.tagName).toBe('svg');
        });

        it('SHELL-57: the spanner is one whole, closed shape, not a thin shape with a stray stroke', () => {
            const r = render(<IconWrench />);
            const paths = [...r.container.querySelectorAll('path')];
            expect(paths).toHaveLength(1);
            const d = paths[0]?.getAttribute('d') ?? '';
            /* every sub-path closes */
            expect(d.match(/M/gi)?.length).toBe(d.match(/z/gi)?.length);
        });
    });

    describe('SHELL-59: the steps start on the system the PC runs', () => {
        const start = async (reply: Response | null) => {
            const p = await page(reply);
            p.open('How do I set up Mabel with my game?');
            return p;
        };
        it('SHELL-59: a Windows PC starts on the Windows steps; another system, and a PC that does not answer, on the Linux ones', async () => {
            expect(chosenSide((await start(network('windows', true))).r)).toBe('Windows');
            expect(chosenSide((await start(network('other', true))).r)).toBe('Linux');
            expect(chosenSide((await start(null)).r)).toBe('Linux');
        });

        it('SHELL-59: the PC is asked again when the link goes live, not once, and a late answer changes the steps', async () => {
            const { r, open, fetchMock } = await page(null, { live: false });
            expect(fetchMock).not.toHaveBeenCalled();
            open('How do I set up Mabel with my game?');
            expect(chosenSide(r)).toBe('Linux');
            fetchMock.mockImplementation(() => Promise.resolve(network('windows', true)));
            r.rerender(<NoGameSteps live />);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(chosenSide(r)).toBe('Windows');
        });

        it('SHELL-59: a choice the player made is kept when the PC answers afterwards', async () => {
            const { r, open, fetchMock } = await page(null, { live: false });
            open('How do I set up Mabel with my game?');
            r.click(side(r, 'Windows'));
            fetchMock.mockImplementation(() => Promise.resolve(network('other', false)));
            r.rerender(<NoGameSteps live />);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            expect(chosenSide(r)).toBe('Windows');
        });
    });

    describe('SHELL-58: the Windows steps say what is true there', () => {
        it('SHELL-58: where Windows games are listed they say there is nothing to set up, and to press Allow', async () => {
            const { r, open, shown } = await page(network('windows', true));
            open('How do I set up Mabel with my game?');
            expect(shown()).toContain(
                `${NOTHING}Start the game as you always do, from Steam or anywhere else. The first time, Mabel asks to read it: press Allow.`,
            );
            expect(r.text()).not.toContain('%command%');
        });

        it('FIRSTRUN-31: where no Windows program is listed they say only what works there, never that there is nothing to set up', async () => {
            const { r, open } = await page(network('windows', false));
            open('How do I set up Mabel with my game?');
            expect(r.container.querySelector('.no-game-q-body p')?.textContent).toBe(EMULATORS);
            expect(r.text()).not.toContain(NOTHING);
            /* and asked for from a Linux PC, where the list says nothing, they say it the same way */
            const other = await page(network('other', false));
            other.open('How do I set up Mabel with my game?');
            other.r.click(side(other.r, 'Windows'));
            expect(other.shown()).toContain(NOTHING);
        });
    });

    describe('SHELL-71: the Linux steps', () => {
        it('SHELL-71, SHELL-84: are From Steam with the launch line and a Copy that writes it on a tap alone, then the line for a terminal, then the emulator note', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            const { r, open, shown } = await page(network('other', false));
            open('How do I set up Mabel with my game?');
            expect(shown()).toContain(
                `From SteamPaste this into the game's launch options.${LINE}CopyOutside SteamPaste this into a terminal, then type the game's own command after it and press Enter.${OUTSIDE}CopyUsing an emulator? Start the game itself, not the emulator's menu.`,
            );
            expect(writeText).not.toHaveBeenCalled();
            act(() => r.click(r.button('Copy')));
            await act(async () => {});
            expect(writeText).toHaveBeenCalledWith(LINE);
            expect(r.text()).toContain('Copied');
        });

        it('SHELL-84: the second Copy writes the line for a terminal with the space the game’s command follows', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            const drawn = await page(network('other', false));
            drawn.open('How do I set up Mabel with my game?');
            const second = drawn.r.container.querySelectorAll<HTMLElement>(
                '[data-launch-line] button',
            )[1];
            act(() => drawn.r.click(second));
            await act(async () => {});
            expect(writeText).toHaveBeenCalledExactlyOnceWith(`${OUTSIDE} `);
        });

        it('SHELL-71: the two lines are the only ones marked data-launch-line, and only the Linux steps hold it', async () => {
            const { r, open } = await page(network('windows', true));
            open('How do I set up Mabel with my game?');
            expect(r.container.querySelector('[data-launch-line]')).toBeNull();
            expect(r.text()).not.toContain('%command%');
            r.click(side(r, 'Linux'));
            expect(r.container.querySelectorAll('[data-launch-line]')).toHaveLength(2);
            r.click(side(r, 'Windows'));
            expect(r.container.querySelector('[data-launch-line]')).toBeNull();
        });

        it('SHELL-71: leaves out the Heroic, Lutris and shortcut line, which waits for the lead to try it', async () => {
            const { r, open } = await page(network('other', false));
            open('How do I set up Mabel with my game?');
            expect(r.text()).not.toMatch(/Heroic|Lutris|shortcut/);
        });

        it('SHELL-71: where the browser has no clipboard (a phone at http://<ip>) or refuses the write, Copy does nothing and the line stays to select', async () => {
            for (const nav of [
                {},
                { clipboard: { writeText: () => Promise.reject(new Error('no')) } },
            ]) {
                vi.stubGlobal('navigator', nav);
                const { r, open } = await page(network('other', false));
                open('How do I set up Mabel with my game?');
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
                expect(r.container.textContent).toContain(LINE);
                expect(r.container.textContent).not.toContain('Copied');
            }
        });

        it('SHELL-71: the 44 px rule is held on Copy, and on the other controls of the page', () => {
            const css = readFileSync(join(process.cwd(), 'packages/web/src/styles.css'), 'utf8');
            expect(css).toMatch(/\.no-game-launch \.no-game-copy \{\s*min-height: 44px;/);
            expect(css).toMatch(/\n\.choice-row \{[^}]*min-height: 44px;/);
            expect(css).toMatch(/\.no-game-action \{[^}]*min-height: 44px;/);
            expect(css).toMatch(/\.no-game-q-button \{[^}]*min-height: 48px;/);
        });
    });

    it('FIRSTRUN-27: with a game running that is not read (Never, or blocked) the page is not drawn', async () => {
        const { r } = await page(null, { running: true });
        expect(r.container.querySelector('button')).toBeNull();
        expect(r.text()).toBe('');
    });

    it('SHELL-60: with a game running that waits for an answer the page is not drawn', async () => {
        const { r } = await page(null, { asked: true });
        expect(r.container.querySelector('button')).toBeNull();
        expect(r.text()).toBe('');
    });

    it('FIRSTRUN-22: with a game allowed and being read the page is not drawn', async () => {
        const { r } = await page(null, { reading: true });
        expect(r.text()).toBe('');
    });
});
