/**
 * Why a running game isn't read (launched outside GameSlate, or a build no plugin reads), as the
 * daemon words it: shown instead of nothing, and gone once a game streams.
 */
export function UnreadGameBanner({
    detail,
    gameRunning,
}: {
    detail: string | null;
    gameRunning: boolean;
}) {
    if (!detail || gameRunning) return null;
    return (
        <div className="unsupported-game" role="status">
            {detail}
        </div>
    );
}
