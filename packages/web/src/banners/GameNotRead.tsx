import { NoGameMark } from './NoGameMark.js';
import { notReadYet, type StoppedReading } from './stopped-words.js';

/** The page while a game runs and nothing of it has been read (REPORTS-60): that Mabel sees it, and
 * what happens next. The game's first state takes its place. */
export function GameNotRead(props: {
    stopped: StoppedReading;
    onDetails: (problemId: number | null) => void;
}) {
    const { title, words } = notReadYet(props.stopped);
    return (
        <main className="fm-main no-game-steps no-game-page">
            <div className="no-game-head">
                <NoGameMark />
                <div className="no-game-said" role="status">
                    <h2 className="no-game-steps-title">{title}</h2>
                    <p className="no-game-sub">{words}</p>
                </div>
                <button
                    type="button"
                    className="text-link-btn no-game-details"
                    onClick={() => props.onDetails(props.stopped.problemId)}
                >
                    Details
                </button>
            </div>
        </main>
    );
}
