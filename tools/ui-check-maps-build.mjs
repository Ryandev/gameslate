import path from 'node:path';
import { DEMO_OLDER_MAPS } from './demo-games.mjs';
import { reach, reachedBy } from './demo-reach.mjs';
import { openPanel, openSettingsPage } from './ui-check-nav.mjs';

/*
 * Maps built by other asset code than the installed plugin's (tools/demo-session.mjs writes the
 * build record): the Map says so once (MAP-17) and the game's page in Settings says so in its Maps block, in the
 * attention colour (SETTINGS-45, SETTINGS-597); maps the installed code built say nothing.
 */

const MAP_NOTICE = "This game's maps were built with";
const PAGE_NOTICE = 'Maps built with';
/* any line about which code built the maps, the "can't tell" ones included: a broken route or a
 * record out of step with the daemon's shows those on maps built now */
const ABOUT_BUILD = /maps were built|built this game's maps/;

/** The run's failures when the check met no Maps block, or no game that has older maps showed its
 * line (a run over some games is excused), and the one line that says what it met. */
export function mapsBuildUnreached(onlyGames) {
    /* the games whose Maps block was read, and those where the older-maps line was seen */
    const measured = [...reachedBy('maps-build')];
    const sawOlder = [...reachedBy('maps-build, older')];
    console.log(
        `ui-check-maps-build: ${measured.length} games measured, the older-maps line seen for ${sawOlder.length === 0 ? 'none' : sawOlder.join(', ')}`,
    );
    if (onlyGames) return [];
    const missed = Object.keys(DEMO_OLDER_MAPS).filter(g => !sawOlder.includes(g));
    return [
        ...(measured.length === 0
            ? ['ui-check-maps-build read no Maps block in any demo game']
            : []),
        ...missed.map(g => `ui-check-maps-build never saw the older-maps line for ${g}`),
    ];
}

/** The game's own page, where its Maps block says which code built the maps (SETTINGS-45,
 * SETTINGS-597): the plugin's page holds none of it. Fails when the block never appears. */
export async function checkGamePageMaps(page, game, expect, outDir) {
    const older = DEMO_OLDER_MAPS[game];
    await page.evaluate(h => (window.location.hash = h), `#settings/games/${game}`);
    const block = page.locator('.game-maps');
    const met = await block
        .first()
        .waitFor({ timeout: 5000 })
        .then(
            () => true,
            () => false,
        );
    /* SETTINGS-597: a check that never met its subject fails, and says so */
    expect(game, met, `the game's page showed no Maps block (.game-maps) to read the notice from`);
    if (!met) return;
    reach('maps-build', game);
    await page.waitForTimeout(300);
    const problems = await block.locator('.plugin-job-note.is-error').allTextContents();
    const headline = (await block.locator('.game-maps-headline').first().textContent()) ?? '';
    const inPage = problems.filter(t => t.startsWith(PAGE_NOTICE));
    /* SETTINGS-45 */
    expect(
        game,
        older ? inPage.length === 1 && inPage[0].includes(older) : problems.length === 0,
        `the game's page said ${JSON.stringify(problems)} of maps ${older ? `${older} built` : 'built now'}`,
    );
    /* SETTINGS-45: older maps never read "Every map is built" beside the rebuild */
    expect(
        game,
        !older || !headline.includes('Every map is built'),
        `the Maps headline said "${headline}" of older maps`,
    );
    if (older && inPage.length === 1) reach('maps-build, older', game);
    if (older)
        await page.screenshot({
            path: path.join(outDir, `demo-${game}-maps-build-page.png`),
            fullPage: true,
        });
}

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
    await openSettingsPage(page, 'games');
    await checkGamePageMaps(page, game, expect, outDir);
    await openPanel(page, 'Map');
}
