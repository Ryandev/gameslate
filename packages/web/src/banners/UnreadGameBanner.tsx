import { launchNoticeOf } from './launch-notice.js';
import { useShowSetup } from './SetupAsk.js';

/**
 * Why a running game isn't read, shown instead of nothing and gone once a game streams: one started
 * without Mabel in a short line with the way to the steps (SHELL-85), anything else as the daemon
 * words it.
 */
export function UnreadGameBanner({
    detail,
    gameRunning,
}: {
    detail: string | null;
    gameRunning: boolean;
}) {
    const showSetup = useShowSetup();
    if (!detail || gameRunning) return null;
    const launch = launchNoticeOf(detail);
    if (launch === null)
        return (
            <div className="unsupported-game" role="status">
                {detail}
            </div>
        );
    return (
        <div className="unsupported-game not-launched" role="status">
            <p>
                {launch.title} is running, but Mabel can&apos;t read it. Close it, then start it
                through Mabel.
            </p>
            <button type="button" className="tool-btn not-launched-how" onClick={showSetup}>
                Show me how
            </button>
        </div>
    );
}
