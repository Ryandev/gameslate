import { useEffect, useState } from 'react';
import type { ConnStatus } from '../session/liveMessages.js';

/** What the front page says of plugins while no game streams (PLUGINS-94, 95): to add them,
 * that the chosen ones are on their way, or that none could be installed; null for nothing to say.
 * Declared here, not in the hook, so the AI prompt's import walk (SETTINGS-53) never reaches the plugin list. */
export type NoPluginsLine = 'add' | 'coming' | 'failed' | null;

/**
 * Whether the daemon streams a game to this screen. Unknown while connecting: until `hello`
 * arrives, a game may be streaming, so the screen claims neither. The App shows
 * `useStreamStatus`, which holds the last known status while connecting.
 */
export type StreamStatus = 'streaming' | 'not-streaming' | 'unknown';

export function streamStatus(connStatus: ConnStatus, gameRunning: boolean): StreamStatus {
    switch (connStatus) {
        case 'connecting':
            return 'unknown';
        case 'live':
            return gameRunning ? 'streaming' : 'not-streaming';
        case 'offline':
            return 'not-streaming';
    }
}

/** How long a dropped link may stay down before a streaming game counts as gone (SHELL-26). */
export const LINK_GRACE_MS = 5000;

/**
 * The stream status, held at the last known one while the link is not live. A reconnect blip
 * (a dropped socket, each attempt passing through 'connecting') must not flash the no-game screen
 * over a game: a streaming game is held for LINK_GRACE_MS of not being live, then counts as not
 * streaming (the PC is unreachable). A daemon that answers "no game" is believed at once. Unknown
 * only until a first status is known.
 */
export function useStreamStatus(connStatus: ConnStatus, gameRunning: boolean): StreamStatus {
    const now = streamStatus(connStatus, gameRunning);
    const [known, setKnown] = useState<StreamStatus>('unknown');
    const [lapsed, setLapsed] = useState(false);
    const away = connStatus !== 'live' && known === 'streaming';
    useEffect(() => {
        if (!away) {
            setLapsed(false);
            return;
        }
        const timer = setTimeout(() => setLapsed(true), LINK_GRACE_MS);
        return () => clearTimeout(timer);
    }, [away]);
    const next: StreamStatus = away ? (lapsed ? 'not-streaming' : 'streaming') : now;
    if (next !== 'unknown' && next !== known) setKnown(next);
    return next === 'unknown' ? known : next;
}

/** The PC can't be reached, and nothing else on the screen says so or stands for it. */
const cantReach = (s: { connStatus: ConnStatus; pageStale: boolean; noGame: boolean }): boolean =>
    s.connStatus !== 'live' && !s.pageStale && !s.noGame;

/**
 * Whether the no-game line was the last thing said with the link up, held while the link is down
 * for LINK_GRACE_MS (SHELL-26): a blip must not swap the line for "can't reach" and back, which a
 * screen reader would read twice.
 */
function useNoGameHeld(connStatus: ConnStatus, noGameNow: boolean): boolean {
    const [saidNoGame, setSaidNoGame] = useState(false);
    const [lapsed, setLapsed] = useState(false);
    if (connStatus === 'live' && noGameNow !== saidNoGame) setSaidNoGame(noGameNow);
    const away = connStatus !== 'live' && saidNoGame;
    useEffect(() => {
        if (!away) {
            setLapsed(false);
            return;
        }
        const timer = setTimeout(() => setLapsed(true), LINK_GRACE_MS);
        return () => clearTimeout(timer);
    }, [away]);
    return away && !lapsed;
}

/** "Waiting for <game>…" once the PC has allowed and is reading it, until its data comes
 * (FIRSTRUN-22): in place of "No game streaming", which the caller holds by `asked`. */
function WaitingLine(props: { reading: string | null; live: boolean }) {
    if (props.reading === null || !props.live) return null;
    return <p>Waiting for {props.reading}…</p>;
}

/** What the plugins are doing while no game streams (PLUGINS-94, 95); nothing when they are as
 * they should be: how to start a game is the page's body (SHELL-25, 57). */
function PluginsLine(props: { noPlugins: NoPluginsLine; onOpenPlugins: (() => void) | undefined }) {
    if (props.noPlugins === null) return null;
    if (props.noPlugins === 'coming') return <p>Mabel's game plugins are on their way.</p>;
    const add = props.noPlugins === 'add';
    return (
        <p>
            {add
                ? 'No game plugins are installed. Add them in'
                : 'No game plugins could be installed. See'}{' '}
            {/* the last words and the full stop stay together on a phone */}
            <span className="no-game-run">
                <button type="button" className="text-link-btn" onClick={props.onOpenPlugins}>
                    Settings → Plugins
                </button>
                .
            </span>
        </p>
    );
}

/** Where Settings is while it is open: its front page, whose card says what is happening, or one of
 * the pages under it. */
export type SettingsWhere = 'front' | 'page';

interface BarLines {
    reading: string | null;
    noPlugins: NoPluginsLine;
    unreachable: boolean;
}

/** What of it the bar says in Settings (SETTINGS-899): nothing on the front page, where the card says
 * it all, and on the pages under it only that the PC can't be reached or that no plugin is there. */
function saidFrom(settings: SettingsWhere | undefined, lines: BarLines): BarLines {
    switch (settings) {
        case undefined:
            return lines;
        case 'front':
            return { reading: null, noPlugins: null, unreachable: false };
        case 'page': {
            const noPlugins = lines.noPlugins === 'coming' ? null : lines.noPlugins;
            return { ...lines, reading: null, noPlugins };
        }
    }
}

/**
 * What the bar says when no game streams to it (SHELL-25): what the plugins are doing, or that the
 * PC can't be reached (the daemon may still miss a game launched outside Mabel, so it doesn't claim
 * none runs). How to start a game is the page's body, and the last game played is not said here.
 */
export function NoGameBanner({
    stream,
    connStatus,
    gameUnread,
    pageStale,
    asked = false,
    reading = null,
    noPlugins = null,
    onOpenPlugins,
    settings,
}: {
    stream: StreamStatus;
    connStatus: ConnStatus;
    /* a game runs that the daemon can't read: UnreadGameBanner says why */
    gameUnread: boolean;
    /* the page can't read the PC: StalePageBanner says so, not that the PC is out of reach */
    pageStale: boolean;
    /** a game is running and waits for an answer: its own line says so (SHELL-60) */
    asked?: boolean;
    /** the game the PC allowed and is reading, whose first data has not come (FIRSTRUN-22) */
    reading?: string | null;
    /** what the PC's plugins are doing, when none is installed (PLUGINS-94, 95) */
    noPlugins?: NoPluginsLine;
    /** opens Settings at Plugins */
    onOpenPlugins?: () => void;
    /** Settings is open: its card says most of this (SETTINGS-899) */
    settings?: SettingsWhere | undefined;
}) {
    const noGameNow = stream === 'not-streaming' && connStatus === 'live' && !gameUnread;
    const held = useNoGameHeld(connStatus, noGameNow);
    if (stream !== 'not-streaming') return null;
    const noGame = (noGameNow || (held && !pageStale)) && !asked;
    const unreachable = cantReach({ connStatus, pageStale, noGame });
    const said = saidFrom(settings, { reading, noPlugins: noGame ? noPlugins : null, unreachable });
    /* SHELL-31: the live region is there, empty, before its first line */
    return (
        <div className="no-game" role="status">
            <WaitingLine reading={said.reading} live={connStatus === 'live'} />
            <PluginsLine noPlugins={said.noPlugins} onOpenPlugins={onOpenPlugins} />
            {said.unreachable && <p>Can't reach Mabel on your PC. Trying again…</p>}
        </div>
    );
}
