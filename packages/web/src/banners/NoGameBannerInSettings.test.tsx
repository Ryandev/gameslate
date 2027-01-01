import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { pluginsData } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { NoGameBanner } from './NoGameBanner.js';
import { ShellBanners } from './ShellBanners.js';

const strip = (over: Partial<ComponentProps<typeof NoGameBanner>> = {}) => {
    const props: ComponentProps<typeof NoGameBanner> = Object.assign(
        {
            stream: 'not-streaming',
            connStatus: 'live',
            gameUnread: false,
            pageStale: false,
        },
        over,
    );
    return render(<NoGameBanner {...props} />);
};
const region = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.no-game[role="status"]');
const OFFLINE = "Can't reach Mabel on your PC. Trying again…";

describe('the no-game strip while Settings is open', () => {
    it.each([
        ['no game', {}],
        ['no plugin', { noPlugins: 'add' }],
        ['a game on its way', { asked: true, reading: 'Doom' }],
        ['the PC out of reach', { connStatus: 'offline' }],
    ] as const)('SETTINGS-899: on the front page it is there and empty (%s)', (_what, over) => {
        const r = strip({ ...over, settings: 'front' });
        expect(region(r)).not.toBeNull();
        expect(region(r)?.childNodes).toHaveLength(0);
    });

    it.each([
        ['no game', {}, ''],
        ['a game on its way', { asked: true, reading: 'Doom' }, ''],
        ['plugins on their way', { noPlugins: 'coming' }, ''],
        ['the PC out of reach', { connStatus: 'offline' }, OFFLINE],
    ] as const)('SETTINGS-899: on a page under it (%s)', (_what, over, text) => {
        const r = strip({ ...over, settings: 'page' });
        expect(region(r)?.textContent).toBe(text);
    });

    it.each(['add', 'failed'] as const)(
        'SETTINGS-899: a page under it says of the plugins what the strip says elsewhere, with its button (%s)',
        noPlugins => {
            const onOpenPlugins = vi.fn();
            const here = strip({ noPlugins, settings: 'page', onOpenPlugins });
            const sentence = region(here)?.textContent ?? '';
            expect(sentence).toContain('Settings → Plugins');
            expect(region(strip({ noPlugins }))?.textContent).toContain(sentence);
            here.click(here.button('Settings → Plugins'));
            expect(onOpenPlugins).toHaveBeenCalledOnce();
        },
    );
});

describe('the shell tells the strip where Settings is', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(pluginsData())))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const shell = (at: { showGlobalSettings: boolean; settingsFront: boolean }, unread = false) => {
        const m = {
            live: {
                consent: null,
                unsupportedGame: unread ? 'Not read: Doom is blocked in Settings.' : null,
                isGameRunning: false,
                connStatus: 'offline',
                pageIsStale: false,
                readingStopped: null,
                gameId: null,
            },
            shell: { openPlugin: vi.fn(), openProblem: vi.fn(), ...at },
            pairingLink: { refused: null, dismiss: vi.fn() },
            packLoad: { error: null, pack: null, loading: false },
            assetProblems: [],
        } as unknown as AppModel;
        const props = {
            m,
            stream: 'not-streaming',
            mayChange: true,
            pairing: undefined,
            hold: false,
            readAway: null,
            onReadAway: vi.fn(),
        } as const;
        return render(<ShellBanners {...props} />).text();
    };

    it('SETTINGS-899: the front page’s strip is silent, a page under it and the app’s own pages are not', () => {
        expect(shell({ showGlobalSettings: true, settingsFront: true })).not.toContain(OFFLINE);
        const under = shell({ showGlobalSettings: true, settingsFront: false });
        expect(under).toContain(OFFLINE);
        expect(shell({ showGlobalSettings: false, settingsFront: false })).toContain(OFFLINE);
    });

    it('SETTINGS-899: a game that isn’t read keeps its strip on the front page', () => {
        expect(shell({ showGlobalSettings: true, settingsFront: true }, true)).toContain(
            'Not read: Doom is blocked in Settings.',
        );
    });
});
