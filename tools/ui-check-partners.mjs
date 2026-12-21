/*
 * COOP-05 in the running app (yarn ui:demo; tools/ui-check-demo.mjs): a co-op partner the demo
 * streams is drawn on the Map as its own mark, apart from the player's arrow: an arrow in a
 * colour of its own (neither the player's red nor another partner's), edged in white, labelled
 * "Player N" at 4.5:1; it points where the partner faces, follows them as they walk and turn,
 * and takes no taps (it opens nothing).
 */

import { channels, contrast } from './css-colour.mjs';
import { demoPartners } from './demo-games.mjs';
import { openPanel } from './ui-check-nav.mjs';

/* how long the demo's partner walks between the two readings: its loop moves it every frame */
const WALK_MS = 1500;
const MIN_CONTRAST = 4.5;
/* how long the Map is given to draw a partner the state carries */
const DRAWN_MS = 3000;
/* partners checked over the run's games: a full run that drew none fails */
let partnersReached = 0;

/** The run's failure when no game drew a partner (a run over some games is excused). */
export function partnersUnreached(onlyGames) {
    return onlyGames || partnersReached > 0
        ? []
        : ['ui-check-partners reached no co-op partner in any demo game'];
}

/* what the page draws for each partner; '' where an element or a style is missing */
const readPartners = page =>
    page.$$eval('.partner-pin', pins => {
        const style = el => (el ? window.getComputedStyle(el) : null);
        return pins.map(pin => {
            const fill = pin.querySelector('.partner-fill');
            const tag = pin.querySelector('.partner-tag');
            const arrow = pin.querySelector('[data-testid=partner-facing]');
            const box = pin.getBoundingClientRect();
            const rect = el => {
                const r = el?.getBoundingClientRect();
                return r && { l: r.left, t: r.top, r: r.right, b: r.bottom };
            };
            return {
                tagBox: tag && style(tag).visibility !== 'hidden' ? rect(tag) : null,
                markBox: rect(pin.querySelector('.partner-mark')),
                player: pin.getAttribute('data-player'),
                headingKnown: pin.getAttribute('data-facing') === 'known',
                label: tag?.textContent,
                markFill: style(fill)?.fill,
                markEdge: style(fill)?.stroke,
                tagInk: style(tag)?.color,
                tagPlate: style(tag)?.backgroundColor,
                facing: arrow?.getAttribute('transform') ?? 'none',
                takesTaps: style(pin).pointerEvents !== 'none',
                at: `${Math.round(box.left)},${Math.round(box.top)}`,
                shown: box.width > 0 && box.height > 0,
            };
        });
    });

const sameColour = (a, b) => channels(a).every((c, i) => Math.abs(c - channels(b)[i]) < 8);
const readsAt = (ink, plate) => Boolean(ink && plate) && contrast(ink, plate) >= MIN_CONTRAST;

/* one partner's marker as first drawn: its label, colours and arrow */
function checkMarker(p, playerFill, report) {
    const who = `partner ${p.player}`;
    report(p.shown, `${who}'s marker has no size`);
    report(p.label === `Player ${p.player}`, `${who} is labelled "${p.label}"`);
    report(
        readsAt(p.tagInk, p.tagPlate),
        `${who}'s label reads at under ${MIN_CONTRAST}:1 (${p.tagInk} on ${p.tagPlate})`,
    );
    report(
        Boolean(playerFill && p.markFill) && !sameColour(p.markFill, playerFill),
        `${who} takes the player's colour (${p.markFill}; the player's arrow is ${playerFill})`,
    );
    /* edged in white, so it reads on the floor as on the dark */
    report(
        /^(rgb|#|color)/.test(p.markEdge ?? '') && sameColour(p.markEdge, '#fcfbf8'),
        `${who}'s mark has no white edge (${p.markEdge})`,
    );
    report(
        p.headingKnown === (p.facing !== 'none'),
        p.headingKnown
            ? `${who} shows no way they face`
            : `${who} shows a way they face, which the game didn't say`,
    );
    report(!p.takesTaps, `${who}'s marker takes taps, and opens nothing`);
}

const crosses = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

/* COOP-07: no partner's label covers another's label or mark; a hidden one is left out */
function checkTagsApart(partners, report) {
    for (const p of partners) {
        if (!p.tagBox) continue;
        for (const q of partners) {
            if (q.player !== p.player)
                report(
                    !crosses(p.tagBox, q.markBox),
                    `COOP-07 partner ${p.player}'s label covers ${q.player}'s mark`,
                );
            if (q.player > p.player && q.tagBox)
                report(
                    !crosses(p.tagBox, q.tagBox),
                    `COOP-07 partner ${p.player}'s label covers ${q.player}'s label`,
                );
        }
    }
}

/* the demo's partners walk and turn their loop: each marker moves, and its notch turns */
function checkFollowed(before, after, report) {
    for (const p of before) {
        const later = after.find(q => q.player === p.player);
        report(later !== undefined, `partner ${p.player} left the Map while walking`);
        report(later?.at !== p.at, `partner ${p.player}'s marker did not move (${p.at})`);
        if (p.headingKnown)
            report(
                later?.facing !== p.facing,
                `partner ${p.player}'s arrow did not turn as they did (${p.facing})`,
            );
    }
}

/** COOP-05 for one game: as many partners drawn as its demo streams, each drawn as above. */
export async function checkPartners(page, game, expect) {
    await openPanel(page, 'Map');
    const report = (ok, msg) =>
        expect(game, ok, msg.startsWith('COOP-07') ? msg : `COOP-05: ${msg}`);
    const streamed = demoPartners(game, 0).length;
    /* the Map draws what the state streams: give it a moment to draw the partners it should */
    if (streamed > 0)
        await page.waitForSelector('.partner-pin', { timeout: DRAWN_MS }).catch(() => {});
    const drawn = await page.locator('.partner-pin').count();
    report(drawn === streamed, `the demo streams ${streamed} partners and the Map draws ${drawn}`);
    if (drawn === 0) return;
    partnersReached += 1;
    const before = await readPartners(page);
    const playerFill = await page
        .locator('.player-pin polygon')
        .first()
        .getAttribute('fill')
        .catch(() => null);
    for (const p of before) checkMarker(p, playerFill, report);
    checkTagsApart(before, report);
    const fills = before.map(p => p.markFill).filter(Boolean);
    report(
        fills.every((f, i) => fills.findIndex(g => sameColour(f, g)) === i),
        `two partners share a colour (${fills.join(', ')})`,
    );
    await page.waitForTimeout(WALK_MS);
    checkFollowed(before, await readPartners(page), report);
}
