import { plainPluginText, type UnsupportedVersion, MAX_WORKING_VERSIONS } from '@gameslate/sdk';
import { KNOWN_PLUGINS, type KnownEntry } from './install/known-plugins.js';

/*
 * A game found in a version no plugin has checked (docs/specs/shell.md, SHELL-32 to 39): what the
 * page is told. The matcher says which game's plugin it was and the build id it read; everything
 * else comes from the core's own list of known plugins (the manifests pinned at release), never
 * from a word the plugin's code gave while running.
 */

/** What a matcher found: the game a plugin reads, and the build id read from the program. */
export interface FoundVersion {
    gameId: string;
    buildId: string | null;
}

const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** The build id as a plain token the screen may show, or null for one that isn't (too long, or
 * with other characters): it is then left out, never cut or cleaned into another id. */
export const plainBuildId = (buildId: string | null): string | null =>
    buildId !== null && BUILD_ID.test(buildId) ? buildId : null;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

/** The notice for `found`, from `index` (the core's pinned plugins). A game the index doesn't
 * list has no name, no versions and no link: the page then says "a game GameSlate knows". */
export function unsupportedVersionNotice(
    found: FoundVersion,
    index: readonly KnownEntry[] = KNOWN_PLUGINS,
): UnsupportedVersion {
    const buildId = plainBuildId(found.buildId);
    for (const entry of index) {
        const game = entry.manifest.games.find(
            g => g.id === found.gameId || (g.aliases ?? []).includes(found.gameId),
        );
        if (!game) continue;
        const works = [
            ...new Set(
                (game.builds ?? []).flatMap(b => (b.version === undefined ? [] : [b.version])),
            ),
        ].slice(0, MAX_WORKING_VERSIONS);
        return {
            /* the listing's title, cleaned again: the one place it reaches the screen unchecked */
            game: plainPluginText(game.title),
            works,
            supportUrl: REPO.test(entry.repo) ? `https://github.com/${entry.repo}/issues` : null,
            buildId,
        };
    }
    return { game: null, works: [], supportUrl: null, buildId };
}
