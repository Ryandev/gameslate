/*
 * The spoiler level the demo's browsers start at (docs/specs/spoilers.md). The demo's checks read
 * every name a page draws, so their browsers start each demo game at "Everything", answered (no
 * first-open pop-up); tools/ui-check-spoilers.mjs sets its own level, and starts one browser with
 * nothing saved to see the pop-up. The key and shape are the app's (packages/web/src/spoilers/spoiler-prefs.ts).
 */

import { withRoom } from './demo-room.mjs';

export const SPOILERS_KEY = 'gameslate.spoilers';

/** The saved spoiler settings with every game in `games` at `level`, reveals as given. */
export function spoilerPrefs(games, level, reveals = []) {
    return {
        startLevel: level,
        games: Object.fromEntries(games.map(g => [g, { level, reveals }])),
    };
}

/** Saves `prefs` before the app's first load in `ctx`, unless the page has saved its own since. */
export async function seedSpoilers(ctx, prefs) {
    await ctx.addInitScript(
        ([key, value]) => {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        },
        [SPOILERS_KEY, JSON.stringify(prefs)],
    );
}

/**
 * The browser with every new context seeded at "Everything" for `games`, so the checks that read
 * names see them all; `raw` is the browser as launched, for a check that sets its own level.
 */
export function showingEverything(browser, games) {
    withRoom(browser);
    return {
        raw: browser,
        newContext: async opts => {
            const ctx = await browser.newContext(opts);
            await seedSpoilers(ctx, spoilerPrefs(games, 'all'));
            return ctx;
        },
        close: () => browser.close(),
    };
}
