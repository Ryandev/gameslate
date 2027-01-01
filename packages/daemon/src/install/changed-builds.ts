import { buildPin, type PluginManifest } from '@mabelguide/sdk';

/** One build of one game, as an Allow keeps it (`reading-consents.json`: game id and build id). */
export interface BuildRef {
    gameId: string;
    buildId: string;
}

/**
 * The builds `before` listed that `after` no longer lists, or lists as another kind (a program or a
 * game image, SETTINGS-48). An Allow given for a build id holds no kind, so it may not outlive
 * either: it is forgotten when another version is installed (SETTINGS-906).
 */
export function changedBuilds(before: PluginManifest, after: PluginManifest): BuildRef[] {
    const kindsAfter = new Map<string, string>();
    for (const game of after.games)
        for (const build of game.builds ?? [])
            kindsAfter.set(`${game.id}\n${build.id}`, buildPin(build).kind);
    return before.games.flatMap(game =>
        (game.builds ?? [])
            .filter(build => kindsAfter.get(`${game.id}\n${build.id}`) !== buildPin(build).kind)
            .map(build => ({ gameId: game.id, buildId: build.id })),
    );
}
