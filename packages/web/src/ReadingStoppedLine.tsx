import type { ReadingStopped } from '@mabelguide/sdk';

/**
 * REPORTS-25: the plugin reading the game failed, so the page has stopped changing. Under the
 * tabs on every page, in the danger red, until the PC says it reads again or the game stops.
 * Only the names from the plugin's listing: nothing its code said. Details opens Settings →
 * About at the problem.
 */
export function ReadingStoppedLine({
    stopped,
    onDetails,
}: {
    stopped: ReadingStopped | null;
    onDetails: (problemId: number | null) => void;
}) {
    if (stopped === null) return null;
    return (
        <div className="unsupported-game reading-stopped" role="alert">
            <p>
                {stopped.plugin} stopped reading {stopped.game}.
            </p>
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
