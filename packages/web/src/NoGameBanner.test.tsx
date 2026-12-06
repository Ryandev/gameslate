import { describe, expect, it } from 'vitest';
import { SETUP_URL } from './appConfig.js';
import { lastPlayedTitle, NoGameBanner, streamStatus, type StreamStatus } from './NoGameBanner.js';
import { TopBar } from './panels/ShellChrome.js';
import type { ConnStatus } from './session/liveMessages.js';
import { state } from './testing/fixtures.js';
import { render } from './testing/render.js';

const NO_GAME =
    'No game streaming. Launch a game through GameSlate to start. How to set up GameSlate';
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

describe('streamStatus', () => {
    it.each<[ConnStatus, boolean, StreamStatus]>([
        ['live', true, 'streaming'],
        ['live', false, 'not-streaming'],
        ['connecting', true, 'unknown'],
        ['connecting', false, 'unknown'],
        ['offline', true, 'not-streaming'],
        ['unauthorized', true, 'not-streaming'],
    ])('connection %s, game running %s: %s', (conn, running, want) => {
        expect(streamStatus(conn, running)).toBe(want);
    });
});

describe('lastPlayedTitle', () => {
    const base: Parameters<typeof lastPlayedTitle>[0] = {
        connStatus: 'live',
        gameRunning: false,
        gameId: 'test-game',
        gameState: state(),
        manifestTitle: 'Test Game',
        packTitle: 'Pack Title',
    };
    it.each([
        ['the manifest title, with no game streaming', base, 'Test Game'],
        [
            'the pack title before the manifest loads',
            { ...base, manifestTitle: undefined },
            'Pack Title',
        ],
        [
            'the id until a title loads',
            { ...base, manifestTitle: undefined, packTitle: undefined },
            'test-game',
        ],
        ['nothing while the game streams', { ...base, gameRunning: true }, null],
        ['nothing while connecting', { ...base, connStatus: 'connecting' as const }, null],
        ['nothing when no game is remembered', { ...base, gameId: null }, null],
        [
            'nothing when a game id is remembered but no state is on screen',
            { ...base, gameState: null },
            null,
        ],
        ['the title while offline', { ...base, connStatus: 'offline' as const }, 'Test Game'],
    ])('gives %s', (_, s, want) => {
        expect(lastPlayedTitle(s)).toBe(want);
    });
});

describe('NoGameBanner', () => {
    it('says no game streams, links the setup steps, and marks the last game as not live', () => {
        const r = render(banner());
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        expect(r.container.querySelector('a')?.getAttribute('href')).toBe(SETUP_URL);
    });

    it('goes away while a game runs, and comes back when it quits', () => {
        const r = render(banner({ lastPlayed: null }));
        expect(r.text()).toBe(NO_GAME);
        r.rerender(banner({ gameRunning: true, lastPlayed: null }));
        expect(r.text()).toBe('');
        /* a stale title never shows while a game streams */
        r.rerender(banner({ gameRunning: true }));
        expect(r.text()).toBe('');
        r.rerender(banner({ gameRunning: false, lastPlayed: 'Test Game' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
    });

    it("doesn't say no game streams when one runs that GameSlate can't read", () => {
        expect(render(banner({ gameUnread: true })).text()).toBe(LAST_PLAYED);
    });

    it('marks the last game as not live while offline, without claiming no game streams', () => {
        expect(render(banner({ connStatus: 'offline', gameRunning: true })).text()).toBe(
            LAST_PLAYED,
        );
        expect(render(banner({ connStatus: 'offline', gameRunning: false })).text()).toBe(
            LAST_PLAYED,
        );
        expect(render(banner({ connStatus: 'offline', lastPlayed: null })).text()).toBe('');
    });
});

describe('while connecting', () => {
    it('says nothing until the daemon answers, though a game may be streaming', () => {
        expect(render(banner({ connStatus: 'connecting' })).text()).toBe('');
        expect(render(banner({ connStatus: 'connecting', gameRunning: true })).text()).toBe('');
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
