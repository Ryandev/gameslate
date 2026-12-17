/*
 * The Items page's key and token row, measured on the offline demo (ui-check-specs.mjs).
 */
import { contrast } from './css-colour.mjs';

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
}

/** The run's failure when no page showed a counter row (a run over some games is excused). */
export function counterRowUnreached(onlyGames) {
    return onlyGames || rowsReached > 0
        ? []
        : ['ui-check-counters reached no counter row in any demo game'];
}
