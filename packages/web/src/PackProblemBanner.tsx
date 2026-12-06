import type { PackLoad } from './hooks/usePackData.js';

/**
 * What's wrong with the game's pack, as the player can act on it: a pack the daemon couldn't
 * serve, or mission labels from an old build (the titles are the committed ones until a rebuild).
 */
export function PackProblemBanner({ load }: { load: PackLoad }) {
    const problem = load.error
        ? `This game's data couldn't be loaded: ${load.error}`
        : (load.pack?.missionLabelsProblem ?? null);
    if (!problem) return null;
    return (
        <div className="unsupported-game" role="status">
            {problem}
        </div>
    );
}
