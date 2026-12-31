import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { CHANGED } from '../hooks/usePlugins.js';
import { pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { NoGameBanner } from './NoGameBanner.js';
import { ShellBanners } from './ShellBanners.js';

/*
 * PLUGINS-94: with no plugin installed the page says so, with the way to Settings → Plugins, in the
 * bar above the page.
 */

const NO_PLUGINS = 'No game plugins are installed. Add them in Settings → Plugins.';

describe('PLUGINS-94: the no-game line when no plugin is installed', () => {
    it('PLUGINS-94: says no plugins are installed, and its button opens Settings → Plugins', () => {
        const open = vi.fn();
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
                noPlugins="add"
                onOpenPlugins={open}
            />,
        );
        expect(r.text()).toBe(NO_PLUGINS);
        expect(r.text()).not.toContain('No game streaming');
        r.click(r.button('Settings → Plugins'));
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('PLUGINS-94: the words that open Settings are a button, not underlined text: underline is only for what opens the browser (SHELL-57)', () => {
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
                noPlugins="add"
                onOpenPlugins={() => undefined}
            />,
        );
        const button = r.button('Settings → Plugins');
        expect(button?.tagName).toBe('BUTTON');
        const css = readFileSync(
            join(process.cwd(), 'packages/web/src/styles.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(
            m => (m[1] ?? '').trim() === '.no-game .no-game-run .text-link-btn',
        )?.[2];
        expect(rule).toBeDefined();
        expect(rule).not.toMatch(/text-decoration:\s*underline/);
        /* drawn as a button: an edge of its own */
        expect(rule).toMatch(/border:\s*1px solid/);
    });

    it('PLUGINS-94: with a plugin installed the bar says nothing of plugins, and no "No game streaming" (SHELL-25)', () => {
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
            />,
        );
        expect(r.text()).toBe('');
    });
});

const listOf = (plugins: unknown[], extra: object = {}) => ({
    plugins,
    job: null,
    hidden: [],
    known: [],
    refused: [],
    installError: null,
    foldersError: null,
    switchesProblem: null,
    reading: [],
    blocks: { problem: null, games: [], folders: [] },
    ...extra,
});

function shellWith(plugins: unknown[], extra: object = {}) {
    const openSettings = vi.fn();
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(listOf(plugins, extra))))),
    );
    const m = {
        live: {
            consent: null,
            unsupportedGame: null,
            isGameRunning: false,
            connStatus: 'live',
            pageIsStale: false,
            readingStopped: null,
            gameId: null,
        },
        shell: { openPlugin: vi.fn(), openProblem: vi.fn(), openSettings },
        pairingLink: { refused: null, dismiss: vi.fn() },
        packLoad: { error: null, pack: null, loading: false },
        assetProblems: [],
    } as unknown as AppModel;
    const r = render(
        <ShellBanners
            m={m}
            stream="not-streaming"
            mayChange
            pairing={undefined}
            hold={false}
            readAway={null}
            onReadAway={vi.fn()}
        />,
    );
    return { r, openSettings };
}

afterEach(() => vi.unstubAllGlobals());

describe('PLUGINS-94: the shell asks the PC what it holds', () => {
    it('PLUGINS-94: an empty plugin list from the PC says no plugins, and the button opens the Plugins page', async () => {
        const { r, openSettings } = shellWith([]);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 20));
        });
        expect(r.text()).toContain(NO_PLUGINS);
        r.click(r.button('Settings → Plugins'));
        expect(openSettings).toHaveBeenCalledWith('plugins');
    });

    it('PLUGINS-94: before the list has come the page claims nothing about plugins', () => {
        const { r } = shellWith([]);
        expect(r.text()).not.toContain('plugins are installed');
    });
});

const settle = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });

describe('PLUGINS-95: the line tells nothing wanted from on their way from none could be installed', () => {
    const COMING = "Mabel's game plugins are on their way.";
    const FAILED = 'No game plugins could be installed. See Settings → Plugins.';

    it('PLUGINS-95: a banner for each state, and only the first and last have the Settings button', () => {
        const words = (noPlugins: 'add' | 'coming' | 'failed') => {
            const r = render(
                <NoGameBanner
                    stream="not-streaming"
                    connStatus="live"
                    gameUnread={false}
                    pageStale={false}
                    noPlugins={noPlugins}
                    onOpenPlugins={vi.fn()}
                />,
            );
            return { text: r.text(), button: r.container.querySelector('button') };
        };
        expect(words('add').text).toBe(NO_PLUGINS);
        expect(words('coming').text).toBe(COMING);
        expect(words('coming').button).toBeNull();
        expect(words('failed').text).toBe(FAILED);
        expect(words('failed').button?.textContent).toBe('Settings → Plugins');
    });

    it('PLUGINS-95: the full stop is in the same unbreakable run as the button', () => {
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
                noPlugins="add"
                onOpenPlugins={vi.fn()}
            />,
        );
        const run = r.container.querySelector('.no-game-run');
        expect(run?.textContent).toBe('Settings → Plugins.');
    });

    it('PLUGINS-95: the chosen ones on their way say so, with no prompt to add them; once the first arrives the line is gone', async () => {
        const { r } = shellWith([], { chosen: 'coming' });
        await settle();
        expect(r.text()).toContain("Mabel's game plugins are on their way.");
        expect(r.text()).not.toContain('Add them in');
        expect(r.text()).not.toContain('No game plugins');
        /* the first one arrives: the list has it, and it is no longer wanted */
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify(listOf([pluginView()], { chosen: null }))),
                ),
            ),
        );
        act(() => {
            window.dispatchEvent(new Event(CHANGED));
        });
        await settle();
        expect(r.text()).not.toContain('on their way');
        expect(r.text()).not.toContain('No game plugins');
    });

    it('PLUGINS-95: every chosen one failed: none could be installed, with the way to Settings', async () => {
        const { r, openSettings } = shellWith([], { chosen: 'failed' });
        await settle();
        expect(r.text()).toContain('No game plugins could be installed.');
        r.click(r.button('Settings → Plugins'));
        expect(openSettings).toHaveBeenCalledWith('plugins');
    });

    it('PLUGINS-95: plugins found and every one refused say none could be installed, not that none is installed', async () => {
        const { r } = shellWith([], {
            refused: [{ id: 'x', name: 'X', version: '1.0.0', reason: 'It needs a newer Mabel' }],
        });
        await settle();
        expect(r.text()).toContain('No game plugins could be installed.');
        expect(r.text()).not.toContain('Add them in');
    });

    it('PLUGINS-95: an old PC that says no `chosen` is read as none chosen', async () => {
        const { r } = shellWith([]);
        await settle();
        expect(r.text()).toContain(NO_PLUGINS);
    });

    it('PLUGINS-95: one refused while the chosen ones are on their way still says on their way', async () => {
        const { r } = shellWith([], {
            chosen: 'coming',
            refused: [{ id: 'x', name: 'X', version: '1.0.0', reason: 'It needs a newer Mabel' }],
        });
        await settle();
        expect(r.text()).toContain('on their way');
    });
    it('STEAMENTRY-03: the focused Settings → Plugins button keeps its padding and takes no margin, so its ring stays inside it', () => {
        const css = readFileSync(
            join(process.cwd(), 'packages/web/src/styles.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(m =>
            (m[1] ?? '').includes('[data-banners] .no-game-run .text-link-btn:focus-visible'),
        );
        expect(rule?.[2]).toContain('padding: 2px 8px');
        expect(rule?.[2]).toContain('margin: 0');
    });
});
