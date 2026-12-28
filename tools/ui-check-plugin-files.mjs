/*
 * FILES-06, 08, 11 in the running app (yarn ui:demo; tools/ui-check-demo.mjs): the plugin with
 * asset code for the demo's game lists the files it reads on its page, the folder in its own
 * element, under its "Build maps" switch. The demo's PC has accepted none (FILES-13), so turning
 * the switch off and on asks first: Cancel leaves it off; Allow sends the yes through the
 * daemon's route and turns it on, and the page then holds every grant accepted.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import { openPluginPage } from './ui-check-nav.mjs';

/* plugins checked over the run's games: a full run that checked none fails */
let reached = 0;

/** The run's failure when no game's plugin had files to show (a run over some games is excused). */
export function pluginFilesUnreached(onlyGames) {
    return onlyGames || reached > 0
        ? []
        : ['ui-check-plugin-files reached no plugin with asset code in any demo game'];
}

/* an option row is a switch (SETTINGS-505), found by that role */
const SWITCH = /Build maps from your game files/;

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

export async function checkPluginFiles(browser, { game, port, expect, outDir }) {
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
        /* the plugin's own page, where its old card's controls now are (SETTINGS-310, 313) */
        const card = await openPluginPage(page, plugin.name);
        await page.waitForTimeout(500);
        const folders = await card.locator('.plugin-files-folder').allTextContents();
        /* FILES-06, FILES-11 */
        fail(
            folders.join('\n') === plugin.files.lines.map(l => l.folder).join('\n'),
            `the page lists folders ${JSON.stringify(folders)}`,
        );
        await checkReview(card, { page, fail, folders, pluginId: plugin.id });
        await offered();
        const toggle = card.getByRole('switch', { name: SWITCH });
        if (plugin.features.assets.on) await toggle.click();
        /* the page's own answer, not a fixed wait: the switch reads off once the PC says so */
        await card.getByRole('switch', { name: SWITCH, checked: false }).waitFor();
        await toggle.click();
        const ask = card.getByRole('group', { name: 'Files this plugin reads' });
        /* FILES-11 */
        fail((await ask.count()) === 1, 'turning map building on asked nothing');
        if ((await ask.count()) !== 1) return;
        await ask.screenshot({ path: path.join(outDir, `demo-${game}-plugin-files-ask.png`) });
        await ask.getByRole('button', { name: 'Cancel' }).click();
        const afterCancel = (await pluginsList(page)).plugins.find(p => p.id === plugin.id);
        fail(afterCancel !== undefined, 'the plugin left the list');
        fail(!afterCancel?.features.assets.on, 'Cancel turned map building on');
        await toggle.click();
        await ask.getByRole('button', { name: 'Allow' }).click();
        await page.waitForTimeout(500);
        const after = (await pluginsList(page)).plugins.find(p => p.id === plugin.id);
        /* FILES-08 */
        fail(after?.files.accepted === true, "Allow didn't record the files shown");
        fail(after?.features.assets.on === true, "Allow didn't turn map building on");
    } finally {
        await closeRouted(ctx);
    }
}
