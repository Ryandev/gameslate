import { SETUP_URL } from './appConfig.js';
import type { ConnStatus } from './session/liveMessages.js';

/** Whether the game on screen is read now: only while connected, with the daemon streaming it. */
export function isShownLive(connStatus: ConnStatus, gameRunning: boolean): boolean {
    return connStatus === 'live' && gameRunning;
}

/** The title of the game on screen when it isn't live (its last state); null when none is shown. */
export function lastPlayedTitle(s: {
    connStatus: ConnStatus;
    gameRunning: boolean;
    /** the game whose state is on screen */
    gameId: string | null;
    /** its title, once its manifest or pack has loaded */
    title: string | undefined;
}): string | null {
    if (!s.gameId || isShownLive(s.connStatus, s.gameRunning)) return null;
    return s.title ?? s.gameId;
}

/**
 * What the screen says when it isn't showing a running game: that none runs (the daemon said
 * so), and that the game still on screen is the one last played, not live.
 */
export function NoGameBanner({
    connStatus,
    gameRunning,
    gameUnread,
    lastPlayed,
}: {
    connStatus: ConnStatus;
    gameRunning: boolean;
    /* a game runs that the daemon can't read: UnreadGameBanner says why */
    gameUnread: boolean;
    /** the title of the game whose state is on screen, or null when none is */
    lastPlayed: string | null;
}) {
    if (isShownLive(connStatus, gameRunning)) return null;
    const noGame = connStatus === 'live' && !gameUnread;
    if (!noGame && !lastPlayed) return null;
    return (
        <div className="no-game" role="status">
            {noGame && (
                <p>
                    No game running. Launch a game to start.{' '}
                    <a href={SETUP_URL} target="_blank" rel="noreferrer">
                        How to set up GameSlate
                    </a>
                </p>
            )}
            {lastPlayed && <p>Last played: {lastPlayed} (not live)</p>}
        </div>
    );
}
