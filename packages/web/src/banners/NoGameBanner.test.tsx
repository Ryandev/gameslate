import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    LINK_GRACE_MS,
    lastPlayedTitle,
    NoGameBanner,
    streamStatus,
    useStreamStatus,
    type NoPluginsLine,
    type StreamStatus,
} from './NoGameBanner.js';
import { PlaceCaption } from '../panels/PlaceCaption.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { render } from '../testing/render.js';

/* the bar says nothing of how to start a game (SHELL-25): the line these tests hold through a blip
 * and a quit is the plugins' own (PLUGINS-94), the one no-game line the bar still has */
const NO_GAME = "Mabel's game plugins are on their way.";
const LAST_PLAYED = 'Last played: Test Game';
const UNREACHABLE = "Can't reach Mabel on your PC. Trying again…";

const banner = (
    over: Partial<{
        connStatus: ConnStatus;
        /** the held status the app passes (default: the link's own) */
        stream: StreamStatus;
        gameRunning: boolean;
        gameUnread: boolean;
        pageStale: boolean;
        lastPlayed: string | null;
        noPlugins: NoPluginsLine;
    }> = {},
) => {
    const p = {
        connStatus: 'live' as const,
        gameRunning: false,
        gameUnread: false,
        pageStale: false,
        lastPlayed: 'Test Game',
        stream: undefined,
        noPlugins: 'coming' as NoPluginsLine,
        ...over,
    };
    return (
        <NoGameBanner
            stream={p.stream ?? streamStatus(p.connStatus, p.gameRunning)}
            connStatus={p.connStatus}
            gameUnread={p.gameUnread}
            pageStale={p.pageStale}
            lastPlayed={p.lastPlayed}
            noPlugins={p.noPlugins}
        />
    );
};

describe('streamStatus', () => {
    it.each<[ConnStatus, boolean, StreamStatus]>([
        ['live', true, 'streaming'],
        ['live', false, 'not-streaming'],
        ['connecting', true, 'unknown'],
        ['connecting', false, 'unknown'],
        ['offline', true, 'not-streaming'],
    ])('connection %s, game running %s: %s', (conn, running, want) => {
        expect(streamStatus(conn, running)).toBe(want);
    });
});

describe('lastPlayedTitle', () => {
    const base: Parameters<typeof lastPlayedTitle>[0] = {
        stream: 'not-streaming',
        gameId: 'test-game',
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
    ])('gives %s', (_, s, want) => {
        expect(lastPlayedTitle(s)).toBe(want);
    });
});

describe('NoGameBanner', () => {
    it('SHELL-25: with plugins as they should be the bar names only the last game played: no "No game streaming" line and no link', () => {
        const r = render(banner({ noPlugins: null }));
        expect(r.text()).toBe(LAST_PLAYED);
        expect(r.container.querySelector('a')).toBeNull();
        expect(render(banner({ noPlugins: null, lastPlayed: null })).text()).toBe('');
    });

    it('SHELL-25: the plugins line and the last game played are both said', () => {
        const r = render(banner());
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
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

    it("doesn't say no game streams when one runs that Mabel can't read", () => {
        expect(render(banner({ gameUnread: true })).text()).toBe(LAST_PLAYED);
    });

    it('SHELL-25: an unreachable PC says so, names the last game, and does not claim no game streams', () => {
        for (const gameRunning of [true, false]) {
            expect(render(banner({ connStatus: 'offline', gameRunning })).text()).toBe(
                UNREACHABLE + LAST_PLAYED,
            );
        }
        expect(render(banner({ connStatus: 'offline', lastPlayed: null })).text()).toBe(
            UNREACHABLE,
        );
    });

    it("SHELL-25: a page that can't read the PC leaves the saying to its own banner", () => {
        expect(render(banner({ connStatus: 'offline', pageStale: true })).text()).toBe(LAST_PLAYED);
    });

    it('SHELL-31: the status region is there, empty, before its first line, and is the same element after', () => {
        const r = render(banner({ gameUnread: true, lastPlayed: null }));
        const region = r.container.querySelector('[role="status"]');
        expect(region).not.toBeNull();
        expect(region?.textContent).toBe('');
        r.rerender(banner({ gameUnread: false, lastPlayed: null }));
        expect(r.container.querySelector('[role="status"]')).toBe(region);
        expect(region?.textContent).toBe(NO_GAME);
        /* a game streaming has no region at all */
        r.rerender(banner({ gameRunning: true, lastPlayed: null }));
        expect(r.container.querySelector('[role="status"]')).toBeNull();
    });

    it('SHELL-25: names no last game when none was played', () => {
        expect(render(banner({ lastPlayed: null })).text()).toBe(NO_GAME);
    });
});

describe('SHELL-26: the no-game line is held through a blip of the link', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('keeps saying no game for the grace, then says the PC is unreachable', () => {
        const r = render(banner());
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        r.rerender(banner({ connStatus: 'offline' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS - 1);
        });
        r.rerender(banner({ connStatus: 'connecting', stream: 'not-streaming' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
    });

    it('a link back inside the grace never changes the line', () => {
        const r = render(banner());
        r.rerender(banner({ connStatus: 'offline' }));
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS - 1);
        });
        r.rerender(banner());
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS * 2);
        });
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
    });

    it('a second blip gets its own full grace, after a first that came back inside it', () => {
        const r = render(banner());
        r.rerender(banner({ connStatus: 'offline' }));
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS - 1);
        });
        r.rerender(banner());
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS * 2);
        });
        r.rerender(banner({ connStatus: 'offline' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS - 1);
        });
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
    });

    it('a second blip gets its own full grace, after a first that lapsed', () => {
        const r = render(banner());
        r.rerender(banner({ connStatus: 'offline' }));
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS);
        });
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        r.rerender(banner());
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        r.rerender(banner({ connStatus: 'offline' }));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS);
        });
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
    });

    it('a PC never seen without a game says it is unreachable at once', () => {
        const r = render(banner({ connStatus: 'offline' }));
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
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
            manifestTitle: 'Test Game',
            packTitle: undefined,
        });
        return (
            <div data-stream={stream}>
                <NoGameBanner
                    stream={stream}
                    connStatus={conn}
                    gameUnread={false}
                    pageStale={false}
                    lastPlayed={lastPlayed}
                    noPlugins="coming"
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
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        for (let attempt = 0; attempt < 3; attempt++) {
            r.rerender(screen('connecting'));
            expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
            r.rerender(screen('offline'));
            expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        }
    });

    it('holds a streaming game through a reconnect, then follows the daemon', () => {
        const r = render(screen('live', true));
        r.rerender(screen('connecting'));
        expect(held(r)).toBe('streaming');
        expect(r.text()).toBe('');
        r.rerender(screen('live', false));
        expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
        /* only the daemon can say no game streams; the held status keeps the last game named,
         * and the PC counts as out of reach only after the grace (SHELL-26) */
        vi.useFakeTimers();
        try {
            r.rerender(screen('connecting'));
            expect(r.text()).toBe(NO_GAME + LAST_PLAYED);
            act(() => {
                vi.advanceTimersByTime(LINK_GRACE_MS);
            });
            expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        } finally {
            vi.useRealTimers();
        }
    });

    describe('SHELL-26: a reconnect blip does not flash the no-game screen', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());
        const wait = (ms: number) =>
            act(() => {
                vi.advanceTimersByTime(ms);
            });

        it('holds a streaming game through a drop and its reconnect attempts', () => {
            const r = render(screen('live', true));
            r.rerender(screen('offline'));
            wait(LINK_GRACE_MS - 1000);
            r.rerender(screen('connecting'));
            wait(500);
            r.rerender(screen('offline'));
            expect(held(r)).toBe('streaming');
            expect(r.text()).toBe('');
            r.rerender(screen('live', true));
            wait(LINK_GRACE_MS * 2);
            expect(held(r)).toBe('streaming');
        });

        it('gives up on the game once the link has been down for the grace, across attempts', () => {
            const r = render(screen('live', true));
            r.rerender(screen('offline'));
            wait(LINK_GRACE_MS - 1000);
            r.rerender(screen('connecting'));
            wait(1000);
            expect(held(r)).toBe('not-streaming');
            r.rerender(screen('offline'));
            expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        });

        it('believes the daemon at once when it says no game streams', () => {
            const r = render(screen('live', true));
            r.rerender(screen('live', false));
            expect(held(r)).toBe('not-streaming');
        });
    });

    it('clears "Last played" when the daemon comes back streaming a game', () => {
        const r = render(screen('offline'));
        r.rerender(screen('connecting'));
        expect(r.text()).toBe(UNREACHABLE + LAST_PLAYED);
        r.rerender(screen('live', true));
        expect(held(r)).toBe('streaming');
        expect(r.text()).toBe('');
    });
});

describe("the map's place caption", () => {
    it('SHELL-23: names the place alone: no game is shown as last played', () => {
        const r = render(<PlaceCaption title="Street" />);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Street');
    });
});

describe('the bar and what it says of starting a game', () => {
    afterEach(() => vi.unstubAllGlobals());
    const bar = async (pcOs: string, asked = false) => {
        const fetchMock = vi.fn(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        lan: false,
                        fixed: false,
                        link: null,
                        pcOs,
                        windowsGames: true,
                        here: true,
                        problem: null,
                    }),
                ),
            ),
        );
        vi.stubGlobal('fetch', fetchMock);
        const r = render(
            <NoGameBanner
                stream="not-streaming"
                connStatus="live"
                gameUnread={false}
                pageStale={false}
                lastPlayed={null}
                asked={asked}
                noPlugins="coming"
            />,
        );
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        return { text: r.text(), fetchMock };
    };

    it('SHELL-25: on every system the bar says nothing of how to start a game, and does not ask the PC what it is', async () => {
        for (const pcOs of ['windows', 'other']) {
            const { text, fetchMock } = await bar(pcOs);
            expect(text).toBe(NO_GAME);
            expect(text).not.toMatch(/No game streaming|How to set up|Launch a game|Start a game/);
            expect(fetchMock).not.toHaveBeenCalled();
        }
    });

    it('SHELL-60: with a game running that waits for an answer there is no no-game line', async () => {
        expect((await bar('windows', true)).text).toBe('');
    });
});
