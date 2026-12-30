/*
 * FILES-06, 08 in the running app (yarn ui:demo; tools/ui-check-demo.mjs): the plugin with asset code
 * for the demo's game lists every folder it reads on the game's permissions page (SETTINGS-857), in full,
 * each folder in its own element, on a phone, an iPad and at 1280 wide. The demo's PC has accepted none (FILES-13), so the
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

/* the folders some places name, in full (FILES-35, 38); a set said once (FILES-36) is its parent's
 * bullet, which no demo game has */
const foldersOf = (places, home) =>
    places.map(p => {
        const at = p.shown ?? p.folder;
        const whole = at.startsWith('~/') && home ? home + at.slice(1) : at;
        return p.sub === null || p.sub === '*' ? whole : `${whole}/${p.sub}`;
    });

const SIZES = [
    { name: 'a phone', width: 390, height: 844 },
    { name: 'an iPad', width: 820, height: 1180 },
    { name: '1280 wide', width: 1280, height: 800 },
];

/* FILES-34 to 38, SETTINGS-857 in the built page: every folder is drawn in full, nothing runs off the
 * card, and a switch is a finger's size */
async function checkFilesSection(page, { fail, places, home }) {
    const section = page.locator('.files-section');
    await section.locator('li').first().waitFor({ timeout: 5000 });
    const shown = await section.locator('.file-group-path').allTextContents();
    const missing = foldersOf(places, home).filter(f => !shown.includes(f));
    fail(missing.length === 0, `the game's permissions leave out ${JSON.stringify(missing)}`);
    fail(!shown.some(f => /[~*]/.test(f)), `a folder isn't in full: ${JSON.stringify(shown)}`);
    fail(
        (await section.locator('details').count()) === 0,
        'something the plugin reads is folded away',
    );
    /* FILES-42: a folder's own characters show, and reorder nothing beside them */
    const text = await section
        .locator('.file-group-path')
        .first()
        .evaluate(el => {
            const { whiteSpace, unicodeBidi } = window.getComputedStyle(el);
            return `${whiteSpace} ${unicodeBidi}`;
        });
    fail(text === 'pre-wrap isolate', `a folder's text is drawn as ${text}`);
    for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const bad = await section.evaluate(el => {
            const wide = [...el.querySelectorAll('.file-group')].flatMap(card => {
                const { left, right } = card.getBoundingClientRect();
                const off = [card, ...card.querySelectorAll('*:not(wbr)')].filter(x => {
                    const r = x.getBoundingClientRect();
                    return r.right > right + 1 || r.left < left - 1;
                });
                const past = right > document.documentElement.clientWidth + 1 ? ['card'] : [];
                return [...past, ...off.map(x => x.className || x.tagName)];
            });
            const small = [...el.querySelectorAll('[role="switch"]')]
                .map(b => b.getBoundingClientRect())
                .filter(r => r.height < 43.5 || r.width < 43.5)
                .map(r => `switch ${r.width}x${r.height}`);
            return [...wide, ...small];
        });
        fail(bad.length === 0, `on ${size.name} the files don't fit: ${bad.join(', ')}`);
    }
    await page.setViewportSize({ width: SIZES[0].width, height: SIZES[0].height });
}

/* FILES-09: with nothing accepted the build button reads "Review files"; it shows the lines and
 * Cancel sends no yes and starts no build */
async function checkReview(card, { page, fail, places, home, pluginId }) {
    const review = card.getByRole('button', { name: 'Review files' });
    fail((await review.count()) === 1, 'the game\'s build button doesn\'t read "Review files"');
    if ((await review.count()) !== 1) return;
    await review.click();
    const ask = card.getByRole('group', { name: 'Files this plugin reads' });
    const shown = await ask.locator('.file-group-path').allTextContents();
    const missing = foldersOf(places, home).filter(f => !shown.includes(f));
    fail(missing.length === 0, `Review files leaves out ${JSON.stringify(missing)}`);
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
        /* the game's permissions page, where what the plugin reads is listed (SETTINGS-857) */
        await openSettingsPage(page, 'permissions');
        await page.evaluate(h => (window.location.hash = h), `#settings/permissions/${game}`);
        const { home, plugins } = await pluginsList(page);
        const places = plugins.find(p => p.id === plugin.id).games.find(g => g.id === game).places;
        await checkFilesSection(page, { fail, places, home });
        /* the game's page, where the build is (SETTINGS-376, 377) */
        await page.evaluate(h => (window.location.hash = h), `#settings/games/${game}`);
        const card = page.locator('.game-page');
        await card.waitFor({ timeout: 5000 });
        await page.waitForTimeout(500);
        await checkReview(card, {
            page,
            fail,
            places: plugin.files.places,
            home,
            pluginId: plugin.id,
        });
        await offered();
    } finally {
        await closeRouted(ctx);
    }
}
