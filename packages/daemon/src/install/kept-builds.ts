import { buildPin, type PluginManifest } from '@mabelguide/sdk';

/** One build of one game, as an Allow keeps it (`reading-consents.json`: game id and build id). */
export interface BuildRef {
    gameId: string;
    buildId: string;
}

/**
 * The builds an Allow may outlive an install on: those `before` and `after` both list, as the same
 * kind (a program or a game image, SETTINGS-48). An Allow given for a build id holds no kind, so
 * it is kept for nothing else (SETTINGS-906). With no `before` (the version in use can't be read)
 * nothing is kept.
 */
export function keptBuilds(before: PluginManifest | undefined, after: PluginManifest): BuildRef[] {
    if (!before) return [];
    const kindsBefore = new Map<string, string>();
    for (const game of before.games)
        for (const build of game.builds ?? [])
            kindsBefore.set(`${game.id}\n${build.id}`, buildPin(build).kind);
    return after.games.flatMap(game =>
        (game.builds ?? [])
            .filter(build => kindsBefore.get(`${game.id}\n${build.id}`) === buildPin(build).kind)
            .map(build => ({ gameId: game.id, buildId: build.id })),
    );
}
