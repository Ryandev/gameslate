import type { GameState } from '@gameslate/sdk';
import { useState } from 'react';
import { SETUP_URL } from './appConfig.js';
import type { ConnStatus } from './session/liveMessages.js';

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
        case 'unauthorized':
            return 'not-streaming';
    }
}

/**
 * The stream status, held at the last known one while a reconnect attempt is connecting: offline,
 * each attempt passes through 'connecting', and the "Last played" line would blink off per attempt.
 * Unknown only until a first status is known.
 */
export function useStreamStatus(connStatus: ConnStatus, gameRunning: boolean): StreamStatus {
    const now = streamStatus(connStatus, gameRunning);
    const [known, setKnown] = useState<StreamStatus>('unknown');
    if (now !== 'unknown' && now !== known) setKnown(now);
    return now === 'unknown' ? known : now;
}

/** The title of the game on screen when it isn't streaming (its last state); null otherwise. */
export function lastPlayedTitle(s: {
    stream: StreamStatus;
    /** the last game's id, remembered even when none of its state is on screen */
    gameId: string | null;
    gameState: GameState | null;
    manifestTitle: string | undefined;
    packTitle: string | undefined;
}): string | null {
    if (!s.gameId || !s.gameState) return null;
    if (s.stream !== 'not-streaming') return null;
    return s.manifestTitle ?? s.packTitle ?? s.gameId;
}

/**
 * What the screen says when no game streams to it: that none does (the daemon may still miss a
 * game launched outside GameSlate, so it doesn't claim none runs), and that the game still on
 * screen is the one last played.
 */
export function NoGameBanner({
    stream,
    connStatus,
    gameUnread,
    lastPlayed,
}: {
    stream: StreamStatus;
    connStatus: ConnStatus;
    /* a game runs that the daemon can't read: UnreadGameBanner says why */
    gameUnread: boolean;
    /** the title of the game whose state is on screen, or null when none is */
    lastPlayed: string | null;
}) {
    if (stream !== 'not-streaming') return null;
    const noGame = connStatus === 'live' && !gameUnread;
    if (!noGame && !lastPlayed) return null;
    return (
        <div className="no-game" role="status">
            {noGame && (
                <p>
                    No game streaming. Launch a game through GameSlate to start.{' '}
                    <a href={SETUP_URL} target="_blank" rel="noreferrer">
                        How to set up GameSlate
                    </a>
                </p>
            )}
            {lastPlayed && <p>Last played: {lastPlayed} (not live)</p>}
        </div>
    );
}
