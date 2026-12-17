/*
 * The Items page's key and token row, measured on the offline demo (ui-check-specs.mjs).
 * The run's phone is 360 px wide (ui-check-demo.mjs), narrower than an iPhone's.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast } from './css-colour.mjs';

/* the demo's screenshot folder (ui-check-demo.mjs) */
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.harness');

/* the text floor (THEME checks elsewhere hold the theme's own pairs to it) */
const TEXT_CONTRAST = 4.5;
/* pages that showed a counter row this run: none means the check held nothing */
let rowsReached = 0;

/**
 * ITEMS-39: a "Pack error" in the counter row, drawn as the Items card draws it: in the error
 * colour and smaller than a count. No demo pack streams a value its format can't show, so a probe
 * with the row's Pack error class stands in the row beside a real count, under the game's skin.
 * Null when the page shows no counter row.
 */
function measurePackError() {
    const row = document.querySelector('.counters-grid .counter-cell .counter-top-row');
    const count = row?.querySelector('.counter-val');
    if (!row || !count) return null;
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

/* a reason as long as a pack could write, with a counter id too long for any card's line */
const LONG_REASON =
    "an_unusually_long_counter_id_no_card_line_can_hold_in_one_piece: 1.5 isn't whole milliseconds";

/**
 * ITEMS-46: the line under a "Pack error" saying why, as the row draws it: a probe line with the
 * row's class is put at the foot of the first counter card, holding a long reason.
 * Null when the page shows no counter row.
 */
function measurePackReason(longReason) {
    const cell = document.querySelector('.counters-grid .counter-cell');
    const top = cell?.querySelector('.counter-top-row');
    const count = top?.querySelector('.counter-val');
    const label = cell?.querySelector('.counter-bottom-row');
    if (!cell || !top || !count || !label) return null;
    /* the card says "Pack error" for the screenshot, its count hidden until removePackReason */
    const value = document.createElement('div');
    value.className = 'counter-val is-pack-error';
    value.textContent = 'Pack error';
    value.dataset.uiCheckProbe = '';
    count.before(value);
    count.style.display = 'none';
    count.dataset.uiCheckHidden = '';
    const probe = document.createElement('span');
    probe.className = 'counter-pack-reason';
    probe.dataset.uiCheckProbe = '';
    probe.textContent = longReason;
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

function removePackReason() {
    for (const probe of document.querySelectorAll('[data-ui-check-probe]')) probe.remove();
    const count = document.querySelector('[data-ui-check-hidden]');
    count?.style.removeProperty('display');
    count?.removeAttribute('data-ui-check-hidden');
}

function checkPackReason(m, { game, at, expect }) {
    /* ITEMS-46 */
    expect(game, m.shown, `${at} the counter row's Pack error reason isn't shown`);
    expect(
        game,
        m.belowLabel,
        `${at} the counter row's Pack error reason isn't on a line at the card's foot, under its label`,
    );
    expect(
        game,
        m.colour === m.muted,
        `${at} the counter row's Pack error reason is drawn in ${m.colour}, not the muted ink ${m.muted}`,
    );
    expect(
        game,
        m.size < m.countSize,
        `${at} the counter row's Pack error reason (${m.size}px) isn't smaller than a count (${m.countSize}px)`,
    );
    const ratio = m.background ? contrast(m.colour, m.background) : 0;
    expect(
        game,
        ratio >= TEXT_CONTRAST,
        `${at} the counter row's Pack error reason reads at ${ratio.toFixed(2)}:1 on ${m.background}, under ${TEXT_CONTRAST}:1`,
    );
    /* a long reason wraps inside the card */
    expect(
        game,
        !m.overflows && m.lines > 1,
        `${at} a long Pack error reason ${m.overflows ? 'overflows its card' : "doesn't wrap"}`,
    );
}

/** Checks the counter row on the page shown, if it has one. */
export async function checkCounterRow(page, { game, at, expect }) {
    const m = await page.evaluate(measurePackError);
    if (!m) return;
    rowsReached++;
    /* ITEMS-39 */
    expect(
        game,
        m.colour === m.danger,
        `${at} the counter row's Pack error is drawn in ${m.colour}, not the error colour ${m.danger}`,
    );
    /* ITEMS-39 */
    expect(
        game,
        m.size < m.countSize,
        `${at} the counter row's Pack error (${m.size}px) isn't smaller than a count (${m.countSize}px)`,
    );
    /* ITEMS-39: red that can still be read on the game's own surface */
    const ratio = m.background ? contrast(m.colour, m.background) : 0;
    expect(
        game,
        ratio >= TEXT_CONTRAST,
        `${at} the counter row's Pack error reads at ${ratio.toFixed(2)}:1 on ${m.background}, under ${TEXT_CONTRAST}:1`,
    );
    const reason = await page.evaluate(measurePackReason, LONG_REASON);
    if (!reason)
        return expect(
            game,
            false,
            `${at} the counter row has no card to put a Pack error reason in`,
        );
    /* the line as a phone shows it, under the game's skin, for a look (review-ui) */
    try {
        await page
            .locator('.counters-grid')
            .first()
            .screenshot({ path: path.join(OUT_DIR, `demo-${game}-pack-reason.png`) });
    } finally {
        await page.evaluate(removePackReason);
    }
    checkPackReason(reason, { game, at, expect });
}

/** The run's failure when no page showed a counter row (a run over some games is excused). */
export function counterRowUnreached(onlyGames) {
    return onlyGames || rowsReached > 0
        ? []
        : ['ui-check-counters reached no counter row in any demo game'];
}
