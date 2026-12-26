/*
 * The Items page's counter cards, its key and token row and its counters sections, measured on
 * the offline demo (ui-check-specs.mjs).
 * The run's phone is 360 px wide (ui-check-demo.mjs), narrower than an iPhone's.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast } from './css-colour.mjs';

/* the demo's screenshot folder (ui-check-demo.mjs) */
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.harness');

/* the text floor (THEME checks elsewhere hold the theme's own pairs to it) */
const TEXT_CONTRAST = 4.5;

/*
 * The cards a "Pack error" can be drawn on: the counter row's (ITEMS-39), and an Items counters
 * section's (ITEMS-46), plain and opening a checklist (a button). Each is measured on the first
 * card of its kind with a count shown; the run fails on a kind no demo game showed (the row's has a
 * stand-in, standInCounterRow).
 */
const CARDS = [
    { kind: 'row', what: "the counter row's", card: '.counters-grid .counter-cell', shot: '' },
    {
        kind: 'items',
        what: "an Items card's",
        card: '.sq-upgrades-grid .sq-upgrade-card:not(.is-tappable)',
        shot: '-items',
    },
    {
        kind: 'items-tappable',
        what: "an Items card's (one opening a checklist)",
        card: '.sq-upgrades-grid .sq-upgrade-card.is-tappable',
        shot: '-items-tappable',
    },
];
/* pages that showed each kind of card this run: none means the check held nothing */
const reached = Object.fromEntries(CARDS.map(c => [c.kind, 0]));

/* marks the first card matching `selector` with a count shown (not the unread mark) and its
 * label row; false when the page has none */
function markCard(selector) {
    const card = [...document.querySelectorAll(selector)].find(
        c =>
            c.querySelector(':scope > .counter-top-row > .counter-val:not(.is-untracked)') &&
            c.querySelector(':scope > .counter-bottom-row'),
    );
    if (!card) return false;
    card.dataset.uiCheckCard = '';
    return true;
}

/**
 * ITEMS-46: the marked card's content starts at its top, as a plain card's does, when the card is
 * taller than it needs (beside a card saying why it's a Pack error): a button centres it. The card
 * is stretched for the measure; the gap from its border box to the top row is then its padding.
 */
function measureTopGap() {
    const card = document.querySelector('[data-ui-check-card]');
    const row = card.querySelector(':scope > .counter-top-row');
    const s = window.getComputedStyle(card);
    card.style.minHeight = `${card.getBoundingClientRect().height + 120}px`;
    const gap = row.getBoundingClientRect().top - card.getBoundingClientRect().top;
    card.style.removeProperty('min-height');
    return { gap, expected: parseFloat(s.paddingTop) + parseFloat(s.borderTopWidth) };
}

/**
 * ITEMS-39: a "Pack error" drawn in the error colour and smaller than a count. No demo pack
 * streams a value its format can't show, so a probe with the Pack error class stands in the
 * marked card's top row beside its real count, under the game's skin.
 */
function measurePackError() {
    const row = document.querySelector('[data-ui-check-card] > .counter-top-row');
    const count = row.querySelector('.counter-val');
    const probe = document.createElement('div');
    probe.className = 'counter-val is-pack-error';
    probe.textContent = 'Pack error';
    row.append(probe);
    const ink = document.createElement('span');
    ink.style.color = 'var(--danger-text)';
    row.append(ink);
    const s = window.getComputedStyle(probe);
    /* what the text sits on: the nearest box that paints a background */
    let under = row;
    while (
        under &&
        /rgba\(0, 0, 0, 0\)|transparent/.test(window.getComputedStyle(under).backgroundColor)
    )
        under = under.parentElement;
    const m = {
        background: under ? window.getComputedStyle(under).backgroundColor : null,
        colour: s.color,
        danger: window.getComputedStyle(ink).color,
        size: parseFloat(s.fontSize),
        countSize: parseFloat(window.getComputedStyle(count).fontSize),
    };
    probe.remove();
    ink.remove();
    return m;
}

/* a fault as long as the core can write one (it prints the pack's value, and the longest number
 * prints like this), three times over: an unbroken run no card's line holds, and several lines */
const LONG_FAULT = "a total of -1.7976931348623157e+308 can't give a percent ".repeat(3).trim();

/**
 * ITEMS-46: the line under a "Pack error" saying why: a probe line with the cards' class is put at
 * the foot of the marked card, holding a long fault, and the card says "Pack error".
 */
function measurePackReason(longFault) {
    const cell = document.querySelector('[data-ui-check-card]');
    const count = cell.querySelector(':scope > .counter-top-row > .counter-val');
    const label = cell.querySelector(':scope > .counter-bottom-row');
    /* the card says "Pack error" for the screenshot, its count hidden until removeProbes */
    const value = document.createElement(count.tagName);
    value.className = 'counter-val is-pack-error';
    value.textContent = 'Pack error';
    value.dataset.uiCheckProbe = '';
    count.before(value);
    count.style.display = 'none';
    count.dataset.uiCheckHidden = '';
    const probe = document.createElement('span');
    probe.className = 'counter-pack-reason';
    probe.dataset.uiCheckProbe = '';
    probe.textContent = longFault;
    cell.append(probe);
    const ink = document.createElement('span');
    ink.style.color = 'var(--muted)';
    cell.append(ink);
    const s = window.getComputedStyle(probe);
    let under = probe;
    while (
        under &&
        /rgba\(0, 0, 0, 0\)|transparent/.test(window.getComputedStyle(under).backgroundColor)
    )
        under = under.parentElement;
    const box = probe.getBoundingClientRect();
    const cellBox = cell.getBoundingClientRect();
    const lineHeight = parseFloat(s.lineHeight);
    const m = {
        background: under ? window.getComputedStyle(under).backgroundColor : null,
        colour: s.color,
        muted: window.getComputedStyle(ink).color,
        shown: s.display !== 'none' && s.visibility === 'visible' && box.height > 0,
        size: parseFloat(s.fontSize),
        countSize: parseFloat(window.getComputedStyle(count).fontSize),
        lines: Math.round(box.height / lineHeight),
        overflows: probe.scrollWidth > probe.clientWidth + 1 || box.right > cellBox.right + 0.5,
        belowLabel: box.top >= label.getBoundingClientRect().bottom - 0.5,
    };
    ink.remove();
    return m;
}

function removeProbes() {
    for (const probe of document.querySelectorAll('[data-ui-check-probe]')) probe.remove();
    const count = document.querySelector('[data-ui-check-hidden]');
    count?.style.removeProperty('display');
    count?.removeAttribute('data-ui-check-hidden');
    document.querySelector('[data-ui-check-card]')?.removeAttribute('data-ui-check-card');
}

function checkPackError(m, { game, at, what, expect }) {
    /* ITEMS-39 */
    expect(
        game,
        m.colour === m.danger,
        `${at} ${what} Pack error is drawn in ${m.colour}, not the error colour ${m.danger}`,
    );
    /* ITEMS-39 */
    expect(
        game,
        m.size < m.countSize,
        `${at} ${what} Pack error (${m.size}px) isn't smaller than a count (${m.countSize}px)`,
    );
    /* ITEMS-39: red that can still be read on the game's own surface */
    const ratio = m.background ? contrast(m.colour, m.background) : 0;
    expect(
        game,
        ratio >= TEXT_CONTRAST,
        `${at} ${what} Pack error reads at ${ratio.toFixed(2)}:1 on ${m.background}, under ${TEXT_CONTRAST}:1`,
    );
}

function checkPackReason(m, { game, at, what, expect }) {
    /* ITEMS-46 */
    expect(game, m.shown, `${at} ${what} Pack error reason isn't shown`);
    expect(
        game,
        m.belowLabel,
        `${at} ${what} Pack error reason isn't on a line at the card's foot, under its label`,
    );
    expect(
        game,
        m.colour === m.muted,
        `${at} ${what} Pack error reason is drawn in ${m.colour}, not the muted ink ${m.muted}`,
    );
    expect(
        game,
        m.size < m.countSize,
        `${at} ${what} Pack error reason (${m.size}px) isn't smaller than a count (${m.countSize}px)`,
    );
    const ratio = m.background ? contrast(m.colour, m.background) : 0;
    expect(
        game,
        ratio >= TEXT_CONTRAST,
        `${at} ${what} Pack error reason reads at ${ratio.toFixed(2)}:1 on ${m.background}, under ${TEXT_CONTRAST}:1`,
    );
    /* a long reason wraps inside the card */
    expect(
        game,
        !m.overflows && m.lines > 1,
        `${at} ${what} long Pack error reason ${m.overflows ? 'overflows its card' : "doesn't wrap"}`,
    );
}

/** Checks a Pack error and its reason on each kind of card the page shows. */
async function checkCard(page, { kind, what, card, shot }, { game, at, expect }) {
    if (!(await page.evaluate(markCard, card))) return;
    reached[kind]++;
    try {
        const top = await page.evaluate(measureTopGap);
        /* ITEMS-46 */
        expect(
            game,
            Math.abs(top.gap - top.expected) <= 1,
            `${at} ${what} count sits ${top.gap.toFixed(1)}px below the card's top, not at its padding (${top.expected}px): a taller card drifts it down`,
        );
        checkPackError(await page.evaluate(measurePackError), { game, at, what, expect });
        const reason = await page.evaluate(measurePackReason, LONG_FAULT);
        /* the line as a phone shows it, under the game's skin, for a look (review-ui) */
        await page
            .locator('[data-ui-check-card]')
            .locator('xpath=..')
            .screenshot({ path: path.join(OUT_DIR, `demo-${game}-pack-reason${shot}.png`) });
        checkPackReason(reason, { game, at, what, expect });
    } finally {
        await page.evaluate(removeProbes);
    }
}

/**
 * No demo game declares a counter row since the Zelda ports dropped theirs (0.8.30), and other packs
 * still do: the page's plain Items card, its real markup, stands in a row as the row's cell.
 */
function standInCounterRow() {
    const card = document.querySelector('.sq-upgrades-grid .sq-upgrade-card:not(.is-tappable)');
    if (!card || document.querySelector('.counters-grid')) return;
    const cell = card.cloneNode(true);
    cell.className = 'counter-cell';
    const row = document.createElement('div');
    row.className = 'counters-grid';
    row.dataset.uiCheckStandIn = '';
    row.append(cell);
    card.closest('.sq-upgrades-grid').before(row);
}

/** Checks the counter row and the Items cards on the page shown, where it has them. */
export async function checkCounterRow(page, ctx) {
    await page.evaluate(standInCounterRow);
    try {
        for (const card of CARDS) await checkCard(page, card, ctx);
    } finally {
        await page.evaluate(() => document.querySelector('[data-ui-check-stand-in]')?.remove());
    }
}

/** The run's failures for each kind of card no page showed (a run over some games is excused). */
export function counterRowUnreached(onlyGames) {
    if (onlyGames) return [];
    return CARDS.filter(c => reached[c.kind] === 0).map(
        c => `ui-check-counters reached no card like ${c.what} in any demo game`,
    );
}
