/*
 * MAP-31 in the running app (yarn ui:demo; tools/ui-check-demo.mjs): a map's place names are
 * readable text over the map, never pins. Each shown name is on a solid plate in the titles' font
 * at 12 px or more, the same size zoomed in, under the pins and the player, covers no pin, group
 * bubble, pin label or other name, and takes no tap: the point under its text is the map's or a pin's.
 */

import { reach, reachedBy } from './demo-reach.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { zoomByKeys } from './ui-check-map-zoom.mjs';
import { untilSo } from './ui-check-still.mjs';

const MIN_NAME_PX = 12;

/** The run's failure when no game drew a place name (a run over some games is excused). */
export function placeNamesUnreached(onlyGames) {
    return onlyGames || reachedBy('place-names').size > 0
        ? []
        : ['ui-check-place-names reached no place name in any demo game'];
}

/* every shown name's text: its box, size, plate, what a tap there reaches, and what it covers */
const readNames = page =>
    page.$eval('.map-viewport', vp => {
        const shown = el =>
            el.getClientRects().length > 0 &&
            window.getComputedStyle(el).visibility !== 'hidden' &&
            window.getComputedStyle(el).opacity !== '0';
        const hit = (a, b) =>
            a.left < b.right - 0.5 &&
            b.left < a.right - 0.5 &&
            a.top < b.bottom - 0.5 &&
            b.top < a.bottom - 0.5;
        const others = [
            ...[...vp.querySelectorAll('.map-landmark')].map(p => [p.firstElementChild, 'a pin']),
            ...[...vp.querySelectorAll('.map-cluster')].map(c => [c, 'a group bubble']),
            ...[...vp.querySelectorAll('.landmark-tag')].map(t => [
                t,
                `pin label "${t.textContent}"`,
            ]),
        ].filter(([el]) => el && shown(el));
        const texts = [...vp.querySelectorAll('.map-place-name-text')].filter(shown);
        /* under the pins and the player, who are drawn over a name */
        /* a z-index of auto is no order at all: NaN fails the comparison */
        const zs = sel =>
            [...vp.querySelectorAll(sel)].map(el => Number(window.getComputedStyle(el).zIndex));
        const nameZ = Math.max(...zs('.map-place-name'));
        const over = [...zs('.map-landmark'), ...zs('.player-pin')];
        /* with no pin or player drawn there is nothing to be under: the check fails, not passes */
        const belowPins = over.length > 0 && over.every(z => nameZ < z);
        return texts.map((t, i) => {
            const box = t.getBoundingClientRect();
            const s = window.getComputedStyle(t);
            const tapped = document.elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2,
            );
            const covers = [
                ...others.filter(([el]) => hit(box, el.getBoundingClientRect())).map(([, w]) => w),
                ...texts
                    .slice(i + 1)
                    .filter(u => hit(box, u.getBoundingClientRect()))
                    .map(u => `the name "${u.textContent}"`),
            ];
            return {
                name: t.textContent,
                height: box.height,
                fontPx: parseFloat(s.fontSize),
                font: s.fontFamily,
                plate: s.backgroundColor,
                tapsIt: tapped !== null && t.parentElement.contains(tapped),
                inPin: t.closest('.map-landmark, .map-cluster, button') !== null,
                covers,
                belowPins,
            };
        });
    });

/* the first family named, without quotes, as the computed style and the variable spell it */
const firstFamily = css =>
    css
        .split(',')[0]
        .trim()
        .replace(/^['"]|['"]$/g, '');

const titleFont = page =>
    page.evaluate(() =>
        window.getComputedStyle(document.documentElement).getPropertyValue('--font-heading'),
    );

function judge(names, { game, at, expect, heading }) {
    for (const n of names) {
        const what = `${at} the place name "${n.name}"`;
        expect(game, n.fontPx >= MIN_NAME_PX, `${what} is ${n.fontPx}px, under ${MIN_NAME_PX}px`);
        expect(
            game,
            firstFamily(heading) === firstFamily(n.font),
            `${what} isn't in the titles' font`,
        );
        /* a see-through colour is reported as rgba() or with a "/ alpha" */
        const solid = !/^rgba\(|\/\s*[\d.]+\)$/.test(n.plate);
        expect(game, solid, `${what} has no solid plate (${n.plate})`);
        expect(game, !n.tapsIt, `${what} takes a tap: the map or a pin should`);
        expect(game, n.belowPins, `${what} isn't drawn under the pins and the player`);
        expect(game, !n.inPin, `${what} is drawn as or inside a pin or a button`);
        expect(game, n.covers.length === 0, `${what} covers ${n.covers.join(', ')}`);
    }
}

/** Checks the Map's place names, at the overview and zoomed in. */
export async function checkPlaceNames(page, game, expect) {
    await openPanel(page, 'Map');
    await page.waitForTimeout(400);
    const heading = await titleFont(page);
    const overview = await readNames(page);
    judge(overview, { game, at: 'overview:', expect, heading });
    if (overview.length > 0) reach('place-names');
    if (overview.length === 0) return;
    await zoomByKeys(page, '+', 2);
    await page.waitForTimeout(400);
    const zoomed = await readNames(page);
    judge(zoomed, { game, at: 'zoomed in:', expect, heading });
    for (const z of zoomed) {
        const before = overview.find(o => o.name === z.name);
        if (before)
            expect(
                game,
                Math.abs(before.height - z.height) < 1,
                `the place name "${z.name}" changed size with the zoom (${before.height} -> ${z.height}px)`,
            );
    }
    await zoomByKeys(page, '-', 2);
    await page.waitForTimeout(200);
    await checkAreaNamesSwitch(page, game, expect);
}

const shownNames = page =>
    page.$$eval(
        '.map-viewport .map-place-name-text',
        els => els.filter(el => el.getClientRects().length > 0).length,
    );

/* Map Options' headings and the rows under each, as the popover lists them (MapChrome.test.tsx's
 * rowsByHeading reads the same in jsdom) */
const optionGroups = page =>
    page.$eval('.panel-config-pop', pop => {
        const groups = { '': [] };
        let heading = '';
        for (const el of pop.querySelectorAll('.pop-subtitle, .opt-row-btn, .opt-slider-head')) {
            if (el.classList.contains('pop-subtitle')) {
                heading = el.textContent;
                groups[heading] = [];
            } else groups[heading]?.push(el.firstElementChild?.textContent ?? '');
        }
        return groups;
    });

/*
 * MAP-33 on a map with place names: Map Options' "Area names" sits under "Map view", apart from
 * the pin switches under "POIs"; off, no name is drawn; on again, they're back.
 */
async function checkAreaNamesSwitch(page, game, expect) {
    const at = 'MAP-33:';
    await page.click('button[aria-label="Map panel options"]');
    const groups = await optionGroups(page);
    expect(
        game,
        groups['Map view']?.includes('Area names') === true,
        `${at} "Area names" isn't under "Map view" (${JSON.stringify(groups)})`,
    );
    expect(
        game,
        groups.POIs?.includes('Secrets & collectibles') === true &&
            !groups.POIs.includes('Area names') &&
            !groups['Map view']?.includes('Secrets & collectibles'),
        `${at} the pin switches aren't apart under "POIs" (${JSON.stringify(groups)})`,
    );
    /* as drawn, capitals and all: the plural stays lower case */
    const heads = await page.$$eval('.panel-config-pop .pop-group-head', els =>
        els.map(el => el.innerText),
    );
    expect(game, heads.includes('POIs'), `${at} the POI heading reads ${JSON.stringify(heads)}`);
    expect(game, groups[''].length === 0, `${at} switches above "Map view": ${groups['']}`);
    const row = page.locator('.panel-config-pop .opt-row-btn', { hasText: 'Area names' });
    await row.click();
    await untilSo(async () => (await shownNames(page)) === 0);
    expect(game, (await shownNames(page)) === 0, `${at} names are drawn with "Area names" off`);
    await row.click();
    await untilSo(async () => (await shownNames(page)) > 0);
    expect(game, (await shownNames(page)) > 0, `${at} no name came back with "Area names" on`);
    await page.click('.panel-config-pop button[aria-label="Close"]');
}
