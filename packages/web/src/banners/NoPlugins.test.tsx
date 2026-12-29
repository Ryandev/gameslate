import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { render } from '../testing/render.js';
import { NoGameBanner } from './NoGameBanner.js';
import { ShellBanners } from './ShellBanners.js';

/*
 * PLUGINS-94: with no plugin installed the page says so, with the way to Settings → Plugins, where
 * it would say "No game streaming".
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
                lastPlayed={null}
                noPlugins
                onOpenPlugins={open}
            />,
        );
        expect(r.text()).toBe(NO_PLUGINS);
        expect(r.text()).not.toContain('No game streaming');
        r.click(r.button('Settings → Plugins'));
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('PLUGINS-94: with a plugin installed the line is the usual one', () => {
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
                lastPlayed={null}
            />,
        );
        expect(r.text()).toContain('No game streaming');
        expect(r.text()).not.toContain('plugins are installed');
    });
});

const listOf = (plugins: unknown[]) => ({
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
});

function shellWith(plugins: unknown[]) {
    const openSettings = vi.fn();
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(listOf(plugins))))),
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
            lastPlayed={null}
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
