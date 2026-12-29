/*
 * FILES-06, 08 in the running app (yarn ui:demo; tools/ui-check-demo.mjs): the plugin with asset code
 * for the demo's game lists the files it reads in the game's Exact details, on its permissions page
 * (SETTINGS-592), the folder in its own element. The demo's PC has accepted none (FILES-13), so the
 * build button on the game's page reads "Review files" (SETTINGS-377): it shows the lines, Cancel
 * sends no yes and starts no build. (Until #895 this was the plugin's page, with a "Build maps"
 * switch whose Allow turned map building on: the plugin's page changes no permission now,
 * SETTINGS-590, so that part is gone with the switch. Written on a machine with no browser: its
 * first run is the Thinkpad's.)
 */

import { closeRouted } from './close-routed.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

/* plugins checked over the run's games: a full run that checked none fails */
let reached = 0;

/** The run's failure when no game's plugin had files to show (a run over some games is excused). */
export function pluginFilesUnreached(onlyGames) {
    return onlyGames || reached > 0
        ? []
        : ['ui-check-plugin-files reached no plugin with asset code in any demo game'];
}

const pluginsList = page => page.evaluate(() => fetch('/api/plugins').then(r => r.json()));

/* the demo PC has no game folders: the list is given one, so the game's row has its button */
async function offerAFolder(ctx, pluginId, gameId, folder) {
    const match = url => url.pathname === '/api/plugins';
    const answering = new Set();
    const answer = async route => {
        const resp = await route.fetch();
        const body = await resp.json();
        const game = body.plugins.find(p => p.id === pluginId)?.games.find(g => g.id === gameId);
        if (game && folder) game.sources = [{ label: 'Demo folder', folder, blocked: false }];
        await route.fulfill({ response: resp, json: body });
    };
    const handle = async route => {
        const one = answer(route);
        answering.add(one);
        try {
            await one;
        } finally {
            answering.delete(one);
        }
    };
    await ctx.route(match, handle);
    /* waits for the answers still on their way before the route comes off, as holdJob does in
     * ui-check-busy.mjs: a request let go when its last route goes, then answered again, ends the demo */
    return async () => {
        await Promise.allSettled([...answering]);
        await ctx.unroute(match, handle);
    };
}

/* FILES-09: with nothing accepted the build button reads "Review files"; it shows the lines and
 * Cancel sends no yes and starts no build */
async function checkReview(card, { page, fail, folders, pluginId }) {
    const review = card.getByRole('button', { name: 'Review files' });
    fail((await review.count()) === 1, 'the game\'s build button doesn\'t read "Review files"');
    if ((await review.count()) !== 1) return;
    await review.click();
    const ask = card.getByRole('group', { name: 'Files this plugin reads' });
    const shown = await ask.locator('.plugin-files-folder').allTextContents();
    fail(shown.join('\n') === folders.join('\n'), `Review files showed ${JSON.stringify(shown)}`);
    fail(
        (await ask.getByRole('button', { name: 'Allow and build' }).count()) === 1,
        'Review files offers no "Allow and build"',
    );
    await ask.getByRole('button', { name: 'Cancel' }).click();
    const after = await pluginsList(page);
    fail(after.job === null, 'Cancel started a build');
    fail(!after.plugins.find(p => p.id === pluginId)?.files.accepted, 'Cancel recorded a yes');
}

export async function checkPluginFiles(browser, { game, port, expect }) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
        const page = await ctx.newPage();
        await page.goto(`http://localhost:${port}/`);
        await page.waitForSelector('[data-panel-tab]');
        const plugin = (await pluginsList(page)).plugins.find(p =>
            p.games.some(g => g.id === game),
        );
        if (!plugin?.features.assets.available) return;
        reached++;
        const fail = (ok, what) => expect(game, ok, `plugin files: ${what}`);
        fail(!plugin.files.accepted, 'the demo PC starts with its files already accepted');
        const offered = await offerAFolder(ctx, plugin.id, game, plugin.files.lines[0]?.folder);
        /* the game's permissions page, where what the plugin reads is listed (SETTINGS-592) */
        await openSettingsPage(page, 'permissions');
        await page.evaluate(h => (window.location.hash = h), `#settings/permissions/${game}`);
        const details = page.locator('.exact-details');
        await details.waitFor({ timeout: 5000 });
        /* the file list's own lines (`.plugin-files`), not the folders the game's maps are built from,
         * which share the folder's class; read once the first line is there, not before the list loads */
        const listed = details.locator('.plugin-files li .plugin-files-folder');
        await listed.first().waitFor({ timeout: 5000 });
        const folders = await listed.allTextContents();
        /* FILES-06 */
        fail(
            plugin.files.lines.every(l => folders.includes(l.folder)),
            `the game's Exact details list folders ${JSON.stringify(folders)}`,
        );
        /* the game's page, where the build is (SETTINGS-376, 377) */
        await page.evaluate(h => (window.location.hash = h), `#settings/games/${game}`);
        const card = page.locator('.game-page');
        await card.waitFor({ timeout: 5000 });
        await page.waitForTimeout(500);
        await checkReview(card, {
            page,
            fail,
            folders: plugin.files.lines.map(l => l.folder),
            pluginId: plugin.id,
        });
        await offered();
    } finally {
        await closeRouted(ctx);
    }
}
