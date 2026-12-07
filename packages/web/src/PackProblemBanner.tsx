import type { PackLoad } from './hooks/usePackData.js';

/**
 * What's wrong with the game's pack, as the player can act on it: a pack the daemon couldn't
 * serve, mission labels from an old build (the titles are the committed ones until a rebuild),
 * or maps built by an older plugin (`mapsProblem`, registryData.ts).
 */
export function PackProblemBanner({
    load,
    mapsProblem,
}: {
    load: PackLoad;
    mapsProblem: string | null;
}) {
    const packProblem = load.error
        ? `This game's data couldn't be loaded: ${load.error}`
        : (load.pack?.missionLabelsProblem ?? null);
    const problems = [packProblem, mapsProblem].flatMap(p => (p ? [p] : []));
    if (problems.length === 0) return null;
    return (
        <div className="unsupported-game" role="status">
            {problems.map(p => (
                <div key={p}>{p}</div>
            ))}
        </div>
    );
}
