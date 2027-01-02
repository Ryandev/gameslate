import { stoppedLine, type StoppedReading } from './banners/stopped-words.js';

/**
 * REPORTS-25, 58, 59: the plugin reading the game failed, so the page has stopped changing. Under
 * the tabs on every page, until the PC says it reads again or the game stops: in the bar's own
 * colour while Mabel tries again by itself, in the danger red once the player has to start the game
 * again. Details opens Settings → About at the problem, which names the plugin.
 */
export function ReadingStoppedLine({
    stopped,
    onDetails,
}: {
    stopped: StoppedReading | null;
    onDetails: (problemId: number | null) => void;
}) {
    if (stopped === null) return null;
    const isOver = stopped.next.kind === 'over';
    return (
        /* a new box when it turns red: a screen reader says what the player must do at once */
        <div
            key={isOver ? 'over' : 'again'}
            className={`unsupported-game reading-stopped${isOver ? ' is-over' : ''}`}
            role={isOver ? 'alert' : 'status'}
        >
            <p>{stoppedLine(stopped)}</p>
            <button
                type="button"
                className="reading-stopped-details"
                onClick={() => onDetails(stopped.problemId)}
            >
                Details
            </button>
        </div>
    );
}
