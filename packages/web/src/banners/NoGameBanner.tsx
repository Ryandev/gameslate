import { useEffect, useState } from 'react';
import { usePcOs, startsByItself } from '../hooks/usePcOs.js';
import { SETUP_URL } from '../settings/appConfig.js';
import type { ConnStatus } from '../session/liveMessages.js';

/** What the front page says of plugins in place of "No game streaming" (PLUGINS-94, 95): to add them,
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

/** The title of the last game played while none streams (SHELL-25); null otherwise. */
export function lastPlayedTitle(s: {
    stream: StreamStatus;
    /** the last game's id, remembered across visits */
    gameId: string | null;
    manifestTitle: string | undefined;
    packTitle: string | undefined;
}): string | null {
    if (!s.gameId || s.stream !== 'not-streaming') return null;
    return s.manifestTitle ?? s.packTitle ?? s.gameId;
}

/** "Waiting for <game>…" once the PC has allowed and is reading it, until its data comes
 * (FIRSTRUN-22): in place of "No game streaming", which the caller holds by `asked`. */
function WaitingLine(props: { reading: string | null; live: boolean }) {
    if (props.reading === null || !props.live) return null;
    return <p>Waiting for {props.reading}…</p>;
}

/** The line when no game streams: what the plugins are doing (PLUGINS-94, 95), or the next steps (SHELL-25). */
function NoGameLine(props: {
    found: boolean;
    noPlugins: NoPluginsLine;
    onOpenPlugins: (() => void) | undefined;
}) {
    if (props.noPlugins === 'coming') return <p>GameSlate's game plugins are on their way.</p>;
    if (props.noPlugins !== null) {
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
    return (
        <p>
            No game streaming.{' '}
            {props.found
                ? 'Start a game GameSlate supports. The first time, it asks to read it.'
                : 'Launch a game through GameSlate to start.'}{' '}
            <a href={SETUP_URL} target="_blank" rel="noreferrer">
                How to set up GameSlate
            </a>
        </p>
    );
}

/**
 * What the screen says when no game streams to it (SHELL-25): that none does (the daemon may still
 * miss a game launched outside GameSlate, so it doesn't claim none runs), or that the PC can't be
 * reached, and the last game played.
 */
export function NoGameBanner({
    stream,
    connStatus,
    gameUnread,
    pageStale,
    lastPlayed,
    asked = false,
    reading = null,
    noPlugins = null,
    onOpenPlugins,
}: {
    stream: StreamStatus;
    connStatus: ConnStatus;
    /* a game runs that the daemon can't read: UnreadGameBanner says why */
    gameUnread: boolean;
    /* the page can't read the PC: StalePageBanner says so, not that the PC is out of reach */
    pageStale: boolean;
    /** the title of the last game played, or null when there is none */
    lastPlayed: string | null;
    /** a game is running and waits for an answer: its own line says so (SHELL-60) */
    asked?: boolean;
    /** the game the PC allowed and is reading, whose first data has not come (FIRSTRUN-22) */
    reading?: string | null;
    /** what the PC's plugins are doing, when none is installed (PLUGINS-94, 95) */
    noPlugins?: NoPluginsLine;
    /** opens Settings at Plugins */
    onOpenPlugins?: () => void;
}) {
    const noGameNow = stream === 'not-streaming' && connStatus === 'live' && !gameUnread;
    const held = useNoGameHeld(connStatus, noGameNow);
    const found = startsByItself(usePcOs(connStatus === 'live'));
    if (stream !== 'not-streaming') return null;
    const noGame = (noGameNow || (held && !pageStale)) && !asked;
    const unreachable = connStatus !== 'live' && !pageStale && !noGame;
    /* SHELL-31: the live region is there, empty, before its first line */
    return (
        <div className="no-game" role="status">
            <WaitingLine reading={reading} live={connStatus === 'live'} />
            {noGame && (
                <NoGameLine found={found} noPlugins={noPlugins} onOpenPlugins={onOpenPlugins} />
            )}
            {unreachable && <p>Can't reach GameSlate on your PC. Trying again…</p>}
            {lastPlayed && <p>Last played: {lastPlayed}</p>}
        </div>
    );
}
