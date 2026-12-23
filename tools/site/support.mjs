/*
 * The "Does it work for me?" table's rows (docs/specs/site.md, SITE-10, 11), made from
 * tools/site/support.json: the support data of the plugins the latest release carries. A game is
 * listed when a build of it was seen working, by its plugin's own record.
 */
import fs from 'node:fs';
import path from 'node:path';

export const SUPPORT_JSON = path.join(import.meta.dirname, 'support.json');

/* What each `verification` says was seen, in the player's words (.claude/rules/memory-offsets.md,
 * "What each verification label means"). attract_only and unit_only are not seen working. */
export const SEEN_HOW = {
    live_played: 'Played live',
    live_route: 'A live run of a route, checked against the screen',
    tas_verified: 'A recorded replay, checked against the screen',
    shared_save: 'A saved game shared online was loaded',
};

/** Games whose memory was read on Windows. The plugins' support data has no operating system in it, so
 * this short record is kept by hand (SITE-11); a test holds each entry to the table. */
export const WINDOWS_SEEN = {
    'castlevania-sotn': {
        how: 'RAM read on Windows 11 in RetroArch and DuckStation: anchor measurements and a title-screen read',
        source: 'docs/specs/windows-memory.md, #21',
    },
};

export const NOT_SEEN = 'Not seen yet';

export function readSupport() {
    return JSON.parse(fs.readFileSync(SUPPORT_JSON, 'utf8'));
}

/** The table's rows, by title, and how many games have a plugin and no run seen working. */
export function supportRows(support) {
    const rows = [];
    let unseen = 0;
    for (const plugin of support.plugins) {
        for (const game of plugin.games) {
            const builds = game.builds
                .filter(b => b.verification in SEEN_HOW)
                .map(b => ({ label: b.label, how: SEEN_HOW[b.verification] }));
            if (builds.length === 0) {
                unseen++;
                continue;
            }
            rows.push({
                gameId: game.gameId,
                title: game.title,
                builds,
                windows: WINDOWS_SEEN[game.gameId]?.how ?? NOT_SEEN,
            });
        }
    }
    rows.sort((a, b) => a.title.localeCompare(b.title));
    return { rows, unseen, release: support.release };
}
