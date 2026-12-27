import type { PairingView } from '@gameslate/sdk';
import { ConnectCard, useCardAsk } from '../panels/ConnectCard.js';

/**
 * The page's body while no game is live (SHELL-57): the next steps, under the banner's message
 * (SHELL-25), so the Map is never an empty page under one line. The last game's title is the
 * pack's own text and is drawn as text.
 */
export function NoGameSteps(props: {
    lastPlayed: string | null;
    pairing: PairingView | undefined;
    /** the screens that are not on the PC (`null` until the PC says) */
    away: number | null;
    recheck?: () => void;
}) {
    const { lastPlayed } = props;
    /* the tray's ask (FIRSTRUN-04): the whole card, and why a turn-on was refused */
    const ask = useCardAsk();
    return (
        <main className="fm-main no-game-steps">
            <h2 className="no-game-steps-title">Nothing to show yet</h2>
            <ol className="no-game-steps-list">
                <li>
                    On your PC, start a game through GameSlate
                    {lastPlayed ? `, such as ${lastPlayed}` : ''}.
                </li>
                <li>Keep this page open: it switches to the game by itself.</li>
                <li>The Map then shows where you are, with the other pages beside it.</li>
            </ol>
            {/* FIRSTRUN-01: where a first-time player sees it, before any game */}
            <ConnectCard
                pairing={props.pairing}
                away={props.away}
                full={ask.asked}
                told={ask.problem}
                {...(props.recheck ? { recheck: props.recheck } : {})}
            />
        </main>
    );
}
