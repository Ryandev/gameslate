import path from 'node:path';
import { DEMO_OLDER_MAPS } from './demo-games.mjs';
import { openPanel, openSettingsPage } from './ui-check-nav.mjs';

/*
 * Maps built by other asset code than the installed plugin's (tools/demo-session.mjs writes the
 * build record): the Map says so once (MAP-17) and the game's row in the cog says so in the
 * attention colour (SETTINGS-45); maps the installed code built say nothing.
 */

const MAP_NOTICE = "This game's maps were built with";
const COG_NOTICE = 'Maps built with';
/* any line about which code built the maps, the "can't tell" ones included: a broken route or a
 * record out of step with the daemon's shows those on maps built now */
const ABOUT_BUILD = /maps were built|built this game's maps/;

export async function checkMapsBuild(page, game, expect, outDir) {
    const older = DEMO_OLDER_MAPS[game];
    await openPanel(page, 'Map');
    await page.waitForTimeout(300);
    const lines = await page.$$eval('.map-bar-bottom .map-nav-problem', els =>
        els.map(e => e.textContent ?? ''),
    );
    const onMap = lines.filter(t => t.startsWith(MAP_NOTICE));
    if (older) {
        /* MAP-17 */
        expect(
            game,
            onMap.length === 1 && onMap[0].includes(`${older}, not the installed `),
            `the Map said ${JSON.stringify(onMap)}, not once that ${older} built its maps`,
        );
        await page.screenshot({ path: path.join(outDir, `demo-${game}-maps-build-map.png`) });
    } else {
        /* MAP-17 */
        const about = lines.filter(t => ABOUT_BUILD.test(t));
        expect(game, about.length === 0, `the Map says of maps built now: ${about}`);
    }
    await openSettingsPage(page, 'plugins');
    /* arriving at Plugins shows the list, the playing game's plugin first and marked (SETTINGS-323):
     * its row opens its page */
    await page.locator('a.plugin-row', { has: page.locator('.plugin-playing') }).click();
    await page.locator('.plugin-page').waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    const problems = await page.$$eval('.plugin-page .plugin-game .plugin-job-note.is-error', els =>
        els.map(e => e.textContent ?? ''),
    );
    const inCog = problems.filter(t => t.startsWith(COG_NOTICE));
    /* SETTINGS-45 */
    expect(
        game,
        older ? inCog.length === 1 && inCog[0].includes(older) : problems.length === 0,
        `the cog said ${JSON.stringify(problems)} of maps ${older ? `${older} built` : 'built now'}`,
    );
    if (older)
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-maps-build-cog.png`),
            fullPage: true,
        });
    await openPanel(page, 'Map');
}
