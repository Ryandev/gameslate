/**
 * A game's theme recolours the shell, never what a colour means: the health meter stays red.
 * Why: the first theme turned SoH's health bar green (2026-12-09).
 * `expect(game, ok, message)` records a failure, as in ui-check-demo.mjs.
 */
import { contrast } from './css-colour.mjs';
import {
    SETTINGS_PAGE_IDS,
    forEachSubtab,
    openFolds,
    openPanel,
    openSettingsHome,
    openSettingsPage,
    panelTabs,
} from './ui-check-nav.mjs';
export async function checkTheme(page, game, expect) {
    const style = (el, prop) => el.ownerDocument.defaultView.getComputedStyle(el)[prop];
    /* the meters show with the items only */
    if (await page.locator('[data-panel-tab="inventory"]').count())
        await openPanel(page, 'Inventory');
    const health = page.locator('.vital-health .vital-fill');
    if (await health.count()) {
        const fill = await health.first().evaluate(style, 'backgroundColor');
        expect(game, fill === 'rgb(216, 72, 58)', `health meter recoloured by the theme (${fill})`);
    }
    if (game === 'ship-of-harkinian') {
        /* the theme's own setting, on the page root: the default accent is the same gold */
        const accent = await page
            .locator('html')
            .evaluate(el => el.style.getPropertyValue('--accent').trim());
        expect(game, accent === '#c8a24a', `the pack's theme isn't applied (--accent ${accent})`);
    }
    await checkTextOnPages(page, game, expect);
}

/* The gold behind a point `y` px down a page card, as #rrggbb. */
function goldAt(top, bottom, y) {
    const f = Math.min(1, Math.max(0, y / GOLD_RUN_PX));
    const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const [a, b] = [hex(top), hex(bottom)];
    return (
        '#' +
        a
            .map((v, i) =>
                Math.round(v + (b[i] - v) * f)
                    .toString(16)
                    .padStart(2, '0'),
            )
            .join('')
    );
}

/* The page's gold runs from --page-top to --page-bottom over its first 240 px (styles.css). */
const GOLD_RUN_PX = 240;

/**
 * Text written straight on a gold page (no panel of its own under it) reads at 4.5:1 against the
 * gold behind it. Why: light text landed on the gold three times on 2026-12-09 (a section's
 * intro, the share help, the Keep-awake switch), each caught only by a screenshot.
 */
/* THEME-02: on every page and in Settings, with every section open */
async function checkTextOnPages(page, game, expect) {
    const framed = await page.locator('html[data-frame="page"], [data-frame="page"]').count();
    if (!framed) return;
    for (const label of await panelTabs(page)) {
        await openPanel(page, label);
        await forEachSubtab(page, name =>
            checkTextOnGold(page, game, name ? `${label} (${name})` : label, expect),
        );
    }
    await openSettingsHome(page);
    await checkTextOnGold(page, game, 'Settings', expect);
    /* every page the list offers (Updates only in the tester's build) */
    for (const id of SETTINGS_PAGE_IDS) {
        await openSettingsHome(page);
        if ((await page.locator(`.settings-row[data-page="${id}"]`).count()) === 0) continue;
        await openSettingsPage(page, id);
        await checkTextOnGold(page, game, `Settings (${id})`, expect);
    }
    await page.keyboard.press('Escape');
}

export async function checkTextOnGold(page, game, where, expect) {
    await openFolds(page);
    await page.waitForTimeout(300);
    const bad = await page.evaluate(() => {
        const out = [];
        /* a gold card is any element painted with the page's gradient, found by its colour, not by a
         * list of classes: the list missed Missions' cards until 2026-12-10 (an empty objectives
         * line on the gold at 1.3:1) */
        const rgb = hex => {
            const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
            return m
                ? `rgb(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)})`
                : null;
        };
        const cards = new Set(document.querySelectorAll('.settings-card'));
        for (const el of document.querySelectorAll('[data-frame="page"] *')) {
            const s = window.getComputedStyle(el);
            const gold = rgb(s.getPropertyValue('--page-top').trim());
            if (gold && s.backgroundImage.includes(gold)) cards.add(el);
        }
        for (const card of cards) {
            const walker = document.createTreeWalker(card, window.NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const text = n.textContent.trim();
                const el = n.parentElement;
                if (!text || !el || !el.getClientRects().length) continue;
                /* on a panel of its own: some ancestor below the card paints a background */
                let onPanel = false;
                for (let a = el; a && a !== card; a = a.parentElement) {
                    const s = window.getComputedStyle(a);
                    if (
                        (s.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
                            s.backgroundColor !== 'transparent') ||
                        s.backgroundImage !== 'none'
                    ) {
                        onPanel = true;
                        break;
                    }
                }
                if (onPanel) continue;
                const cs = window.getComputedStyle(card);
                out.push({
                    text: text.slice(0, 40),
                    color: window.getComputedStyle(el).color,
                    y: el.getBoundingClientRect().bottom - card.getBoundingClientRect().top,
                    top: cs.getPropertyValue('--page-top').trim(),
                    bottom: cs.getPropertyValue('--page-bottom').trim(),
                    /* the clip pattern (.visually-hidden, or inside one) is read aloud, never seen */
                    hidden: el.closest('.visually-hidden') !== null,
                });
            }
        }
        return out;
    });
    for (const b of bad) {
        const missed = goldTextMissed(b);
        expect(game, missed === null, `${where}: ${missed}`);
    }
}

/** Why seen text on the gold page is under 4.5:1, or null. Text only a screen reader gets (the
 * visually-hidden clip) is not seen, so it has no ratio to hold. */
export function goldTextMissed(b) {
    if (b.hidden) return null;
    const ratio = contrast(b.color, goldAt(b.top, b.bottom, b.y));
    return ratio >= 4.5
        ? null
        : `text on the gold page under 4.5:1 (${ratio.toFixed(1)}): "${b.text}"`;
}
