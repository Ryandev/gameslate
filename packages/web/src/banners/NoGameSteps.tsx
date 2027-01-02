import type { PairingView } from '@mabelguide/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { usePcOs } from '../hooks/usePcOs.js';
import { ConnectCard, useCardAsk } from '../panels/ConnectCard.js';
import { NoGameMark } from './NoGameMark.js';
import { wantsSetUp } from './launch-notice.js';
import { NoGameQuestions } from './NoGameQuestions.js';

export { OUTSIDE_STEAM_LINE, STEAM_LAUNCH_LINE } from './SetupHelp.js';

/** A game is running that the PC does not read, so the steps to start one are not for it
 * (FIRSTRUN-27): the PC says so by the line under the bar, which is how it tells Never, a blocked
 * game and an unsupported one alike (`unsupportedGame`), or by a plugin's failed read
 * (`readingStopped`). A streaming game has a page and needs neither. One started without Mabel does
 * need the steps, and has the page (SHELL-85). */
export const gameRunsUnread = (live: AppModel['live']): boolean =>
    live.readingStopped !== null ||
    (live.unsupportedGame !== null && !wantsSetUp(live.consent, live.unsupportedGame));

/**
 * The page's body while no game is live (SHELL-57): what it is waiting for, three questions that
 * open in place, and the small Connect button on the PC's own page (FIRSTRUN-01).
 */
export function NoGameSteps(props: {
    /** who this page is to the PC: the Connect card is its own (FIRSTRUN-01); none until it says */
    pairing?: PairingView | undefined;
    /** the screens that are not on the PC (`null` until the PC says) */
    away?: number | null;
    recheck?: () => void;
    /** the link to the PC is live: when it goes live the PC is asked what it is (SHELL-59) */
    live?: boolean;
    /** a game is running and waits for an answer: its own line says so, not this page (SHELL-60) */
    asked?: boolean;
    /** the game allowed and read, whose first data is on its way: the banner says so (FIRSTRUN-22) */
    reading?: boolean;
    /** a game is running that is not being read (the player said Never, or it is blocked): the
     * banner says so, and the steps to start a game are not for it (FIRSTRUN-27) */
    running?: boolean;
}) {
    const { live = true, asked = false } = props;
    /* the tray's ask (FIRSTRUN-04): the whole card, and why a turn-on was refused */
    const ask = useCardAsk();
    const pc = usePcOs(live);
    if (asked || props.reading === true || props.running === true)
        return <main className="fm-main no-game-steps" />;
    return (
        <main className="fm-main no-game-steps no-game-page">
            <div className="no-game-head">
                <NoGameMark />
                <h2 className="no-game-steps-title">Ready when you are</h2>
                {/* SHELL-83: on Linux only a game started through Mabel is read */}
                <p className="no-game-sub">
                    {pc?.pcOs === 'other'
                        ? "On Linux, start your game through Mabel and it'll appear here."
                        : "Start a game and it'll appear here."}
                </p>
            </div>
            <NoGameQuestions pc={pc} />
            {/* FIRSTRUN-01: where a first-time player sees it, before any game */}
            <ConnectCard
                pairing={props.pairing}
                away={props.away ?? null}
                small
                full={ask.asked}
                told={ask.problem}
                {...(props.recheck ? { recheck: props.recheck } : {})}
            />
        </main>
    );
}
