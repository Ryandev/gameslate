/*
 * DEMO-42 in the demo page check (tools/ui-check-demo-page.mjs, through attractThenStart): the
 * reels kill and pick up by themselves, and the plugin reads it. While a reel plays a level, an
 * item pin the Map drew as there turns done once the reel's marine takes it (its pickup read as
 * collected) while other items' pins stay there, and the Inventory's Kills and Items counts rise,
 * Kills at least once while Items holds (so they are not one number read twice). Nothing is
 * traced from the reel: each expectation is the page's own earlier reading of the same reel's
 * run of its level.
 */

/* Freedoom 1's DEMO1 (E1M6) is 7117 tics at 35 a second (about 3 minutes 23 seconds): its kills
 * start at once, its items rise about 1 and 1 1/2 minutes in, and pickups turn pins done from
 * about 40 s on. The check may catch it late; with room for a loaded machine. */
const REEL_MS = 300_000;
const POLL_MS = 1000;
/* a reader that lost the thing list reads every item seen as gone at once */
const MOST_TURNED_IN_ONE_POLL = 3;
/* a pin the plugin clears by finding a secret, not by a pickup (mabelguide-idtech1's pins.ts) */
const NOT_A_PICKUP = new Set(['Secret', 'Secret Exit', 'Exit', 'Player Start']);

/* the reel's level from the live line, or null between reels and once a game has started */
const reelLevel = page =>
    page.evaluate(() => {
        const line = document.querySelector('[data-testid=live-status]');
        const level = line?.getAttribute('data-location') ?? 'title';
        return line?.getAttribute('data-phase') === 'title' && level !== 'title' ? level : null;
    });

/* the Map's pins that a pickup can clear, each by label and place, and whether it reads done */
const itemPins = (page, notPickups) =>
    page.evaluate(
        skip =>
            [...document.querySelectorAll('#app .map-landmark:not(.is-live-enemy)')].flatMap(
                pin => {
                    const title = pin.getAttribute('title') ?? '';
                    /* a done pin's title ends in its pack's done word ("Opened", "Collected",
                     * "Found"), so the label is the title without it: a fixed list of words
                     * missed Doom's "Collected" (2026-12-21) and the pin never read done */
                    const named = title.replace(/^Tap for options: /, '');
                    const label = pin.classList.contains('is-done')
                        ? named.replace(/ \([^()]+\)$/, '')
                        : named;
                    if (skip.includes(label) || pin.classList.contains('kind-note')) return [];
                    return [
                        {
                            key: `${label}@${pin.style.left},${pin.style.top}`,
                            done: pin.classList.contains('is-done'),
                        },
                    ];
                },
            ),
        notPickups,
    );

/* the Inventory's "This level" counts, as `n` of `of`, or null where a card reads nothing */
const levelCounts = page =>
    page.evaluate(() => {
        const count = label => {
            const card = [...document.querySelectorAll('#app .sq-upgrade-card')].find(
                c => c.querySelector('.counter-lbl')?.textContent === label,
            );
            const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(
                card?.querySelector('.counter-val')?.textContent ?? '',
            );
            return m ? { n: Number(m[1]), of: Number(m[2]) } : null;
        };
        return { kills: count('Kills'), items: count('Items') };
    });

/* what one reel's run of a level has shown so far */
export const freshRun = level => ({ level, open: new Set(), first: null, last: null });

/* a pin seen open on this run that now reads done turned as the marine took it; many at once,
 * or every one seen, is a reader that lost the level's things */
export function notePins(run, pins, seen) {
    const turned = pins.filter(p => p.done && run.open.has(p.key));
    const stillOpen = pins.filter(p => !p.done && run.open.has(p.key));
    const massTurn =
        turned.length > MOST_TURNED_IN_ONE_POLL || (turned.length > 0 && stillOpen.length === 0);
    if (massTurn) {
        seen.massTurn ??= `${turned.length} turned at once, ${stillOpen.length} left, on ${run.level}`;
    } else if (turned.length > 0) {
        seen.turned ??= `${turned[0].key} on ${run.level}`;
    }
    for (const p of pins) {
        if (p.done) run.open.delete(p.key);
        else run.open.add(p.key);
    }
}

/* a count rose on this run when it is above the run's first reading and within its total */
const rose = (first, now) =>
    now.n > first.n && now.n <= now.of ? `${first.n} -> ${now.n} of ${now.of}` : null;

export function noteCounts(run, counts, seen) {
    run.first ??= counts;
    const { first, last } = run;
    seen.killsRose ??= rose(first.kills, counts.kills);
    seen.itemsRose ??= rose(first.items, counts.items);
    if (last && counts.kills.n > last.kills.n && counts.items.n === last.items.n)
        seen.killsOnly ??= `kills ${last.kills.n} -> ${counts.kills.n}, items ${counts.items.n}`;
    run.last = counts;
}

/* the counts from the Inventory, read only while the same reel's level still plays */
async function countsOnLevel(page, level) {
    await page.click('[data-panel-tab="inventory"]');
    const counts = await levelCounts(page);
    await page.click('[data-panel-tab="map"]');
    const same = (await reelLevel(page)) === level;
    return same && counts.kills && counts.items ? counts : null;
}

/** Watches the reels until DEMO-42's things are all seen, or REEL_MS runs out, and returns what
 * was seen for the caller's `expect`s. */
async function watchReels(page) {
    const seen = {
        turned: null,
        massTurn: null,
        killsRose: null,
        itemsRose: null,
        killsOnly: null,
    };
    const deadline = Date.now() + REEL_MS;
    let run = freshRun(null);
    const allSeen = () => seen.turned && seen.killsRose && seen.itemsRose && seen.killsOnly;
    while (Date.now() < deadline && !allSeen()) {
        const level = await reelLevel(page);
        /* a new reel, or the same level come round again, is a run of its own */
        if (level !== run.level) run = freshRun(level);
        if (level !== null) {
            notePins(run, await itemPins(page, [...NOT_A_PICKUP]), seen);
            const counts = await countsOnLevel(page, level);
            if (counts) noteCounts(run, counts, seen);
        }
        await page.waitForTimeout(POLL_MS);
    }
    return seen;
}

/** DEMO-42: during a reel an item pin turns done, and Kills and Items rise. Needs the Map on
 * screen; leaves it there. */
export async function reelPickupsShown(page, expect, dumpPage) {
    const seen = await watchReels(page);
    const failed = [];
    const check = (ok, message) => {
        expect(ok, message);
        if (!ok) failed.push(message);
    };
    check(
        seen.turned !== null,
        'DEMO-42: during an attract reel no item pin on the Map turned done as the marine took it',
    );
    check(
        seen.massTurn === null,
        `DEMO-42: during an attract reel the item pins turned done together (${seen.massTurn}), not as the marine took them`,
    );
    check(
        seen.killsRose !== null,
        "DEMO-42: during an attract reel the Inventory's Kills never rose",
    );
    check(
        seen.itemsRose !== null,
        "DEMO-42: during an attract reel the Inventory's Items never rose",
    );
    check(
        seen.killsOnly !== null,
        'DEMO-42: during an attract reel Kills never rose while Items held (one number read as both?)',
    );
    if (failed.length > 0) await dumpPage(page, 'reel-pickups');
    return seen;
}
