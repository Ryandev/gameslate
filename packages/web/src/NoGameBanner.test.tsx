import { describe, expect, it } from 'vitest';
import { SETUP_URL } from './appConfig.js';
import {
    lastPlayedTitle,
    NoGameBanner,
    streamStatus,
    useStreamStatus,
    type StreamStatus,
} from './NoGameBanner.js';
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
) => {
    const p = {
        connStatus: 'live' as const,
        gameRunning: false,
        gameUnread: false,
        lastPlayed: 'Test Game',
        ...over,
    };
    return (
        <NoGameBanner
            stream={streamStatus(p.connStatus, p.gameRunning)}
            connStatus={p.connStatus}
            gameUnread={p.gameUnread}
            lastPlayed={p.lastPlayed}
        />
    );
};

const topBar = (lastPlayed: boolean) => (
    <TopBar
        enabledPanels={['map', 'inventory']}
        currentPanel="map"
        onSelect={() => undefined}
        logo={null}
        tabIconSrc={() => null}
        plateTitles={null}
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
        stream: 'not-streaming',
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
        ['nothing while the game streams', { ...base, stream: 'streaming' as const }, null],
        ['nothing while the status is unknown', { ...base, stream: 'unknown' as const }, null],
        ['nothing when no game is remembered', { ...base, gameId: null }, null],
        [
            'nothing when a game id is remembered but no state is on screen',
            { ...base, gameState: null },
            null,
        ],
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

describe('useStreamStatus', () => {
    /* the App's wiring: one held status feeds the banner and the "Last played" title */
    function Screen({ conn, running }: { conn: ConnStatus; running: boolean }) {
        const stream = useStreamStatus(conn, running);
        const lastPlayed = lastPlayedTitle({
            stream,
            gameId: 'test-game',
            gameState: state(),
            manifestTitle: 'Test Game',
            packTitle: undefined,
        });
        return (
            <div data-stream={stream}>
                <NoGameBanner
                    stream={stream}
                    connStatus={conn}
                    gameUnread={false}
                    lastPlayed={lastPlayed}
                />
            </div>
        );
    }
    const screen = (conn: ConnStatus, running = false) => <Screen conn={conn} running={running} />;
    const held = (r: ReturnType<typeof render>) =>
        r.container.querySelector('[data-stream]')?.getAttribute('data-stream');

    it('says nothing on first load until a status is known', () => {
        expect(render(screen('connecting', true)).text()).toBe('');
        expect(render(screen('connecting', false)).text()).toBe('');
    });

    it('keeps "Last played" through each reconnect attempt while offline', () => {
        const r = render(screen('connecting'));
        r.rerender(screen('offline'));
        expect(r.text()).toBe(LAST_PLAYED);
        for (let attempt = 0; attempt < 3; attempt++) {
            r.rerender(screen('connecting'));
            expect(r.text()).toBe(LAST_PLAYED);
            r.rerender(screen('offline'));
            expect(r.text()).toBe(LAST_PLAYED);
        }
    });

    it('holds a streaming game through a reconnect, then follows the daemon', () => {
        const r = render(screen('live', true));
        r.rerender(screen('connecting'));
        expect(held(r)).toBe('streaming');
        expect(r.text()).toBe('');
        r.rerender(screen('live', false));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        /* only the daemon can say no game streams; the held status keeps the last game marked */
        r.rerender(screen('connecting'));
        expect(r.text()).toBe(LAST_PLAYED);
    });

    it('clears "Last played" when the daemon comes back streaming a game', () => {
        const r = render(screen('offline'));
        r.rerender(screen('connecting'));
        expect(r.text()).toBe(LAST_PLAYED);
        r.rerender(screen('live', true));
        expect(held(r)).toBe('streaming');
        expect(r.text()).toBe('');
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
