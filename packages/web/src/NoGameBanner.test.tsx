import { describe, expect, it } from 'vitest';
import { SETUP_URL } from './appConfig.js';
import { isShownLive, lastPlayedTitle, NoGameBanner } from './NoGameBanner.js';
import { TopBar } from './panels/ShellChrome.js';
import type { ConnStatus } from './session/liveMessages.js';
import { render } from './testing/render.js';

const NO_GAME = 'No game running. Launch a game to start. How to set up GameSlate';
const LAST_PLAYED = 'Last played: Test Game (not live)';

const banner = (
    over: Partial<{
        connStatus: ConnStatus;
        gameRunning: boolean;
        gameUnread: boolean;
        lastPlayed: string | null;
    }> = {},
) => (
    <NoGameBanner
        connStatus="live"
        gameRunning={false}
        gameUnread={false}
        lastPlayed="Test Game"
        {...over}
    />
);

const topBar = (lastPlayed: boolean) => (
    <TopBar
        enabledPanels={['map', 'inventory']}
        currentPanel="map"
        onSelect={() => undefined}
        locationTitle="Street"
        lastPlayed={lastPlayed}
        openPanelOptions={null}
        setOpenPanelOptions={() => undefined}
        onOpenSettings={() => undefined}
    />
);

describe('isShownLive', () => {
    it.each<[ConnStatus, boolean, boolean]>([
        ['live', true, true],
        ['live', false, false],
        ['connecting', true, false],
        ['offline', true, false],
        ['unauthorized', true, false],
    ])('connection %s, game running %s: live is %s', (conn, running, want) => {
        expect(isShownLive(conn, running)).toBe(want);
    });
});

describe('lastPlayedTitle', () => {
    const base = {
        connStatus: 'live' as const,
        gameRunning: false,
        gameId: 'test-game',
        title: 'Test Game',
    };
    it.each([
        ['the title, with no game running', base, 'Test Game'],
        ['the id until the title loads', { ...base, title: undefined }, 'test-game'],
        ['nothing while the game runs', { ...base, gameRunning: true }, null],
        ['nothing when no game is on screen', { ...base, gameId: null }, null],
        ['the title while offline', { ...base, connStatus: 'offline' as const }, 'Test Game'],
    ])('gives %s', (_, s, want) => {
        expect(lastPlayedTitle(s)).toBe(want);
    });
});

describe('NoGameBanner', () => {
    it('says no game runs, links the setup steps, and marks the last game as not live', () => {
        const r = render(banner());
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        expect(r.container.querySelector('a')?.getAttribute('href')).toBe(SETUP_URL);
    });

    it('goes away while a game runs, and comes back when it quits', () => {
        const r = render(banner({ lastPlayed: null }));
        expect(r.text()).toBe(NO_GAME);
        r.rerender(banner({ gameRunning: true, lastPlayed: null }));
        expect(r.text()).toBe('');
        r.rerender(banner({ gameRunning: false, lastPlayed: 'Test Game' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
    });

    it("doesn't say no game runs when one runs that GameSlate can't read", () => {
        expect(render(banner({ gameUnread: true })).text()).toBe(LAST_PLAYED);
    });

    it('marks the last game as not live while not connected, without claiming no game runs', () => {
        expect(render(banner({ connStatus: 'offline', gameRunning: true })).text()).toBe(
            LAST_PLAYED,
        );
        expect(render(banner({ connStatus: 'connecting' })).text()).toBe(LAST_PLAYED);
        expect(render(banner({ connStatus: 'offline', lastPlayed: null })).text()).toBe('');
    });
});

describe('TopBar caption', () => {
    it('names the place, marked "Last played" when the game is not live', () => {
        const caption = (r: ReturnType<typeof render>) =>
            r.container.querySelector('.fm-stage-caption')?.textContent;
        const r = render(topBar(false));
        expect(caption(r)).toBe('Street');
        r.rerender(topBar(true));
        expect(caption(r)).toBe('Last played · Street');
    });
});
