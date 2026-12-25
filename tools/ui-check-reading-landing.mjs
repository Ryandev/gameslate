/* What the stopped line's Details check (docs/specs/reports.md, REPORTS-52) measures in the page
 * and the words it fails with, kept apart from the browser so a test can hold the words. */

/* the app keeps settling the row into view for this long (SETTLE_LIMIT_MS in
 * packages/web/src/panels/settle-into-view.ts; tests/ui-check-reading-landing.test.ts holds the
 * two equal) */
export const SETTLE_LIMIT_MS = 3000;
/* the check waits that plus a margin, so it never ends before the app has given up */
export const LANDING_WAIT_MS = SETTLE_LIMIT_MS + 1000;

/** Waits in the page, once, until the row is on screen or `waitMs` has gone, then reads everything
 * in that same frame. Runs in the browser: it must not use anything from this file. */
export function measureLanding({ id, waitMs }) {
    const rect = el => {
        const r = el?.getBoundingClientRect();
        return {
            top: r ? r.top : null,
            bottom: r ? r.bottom : null,
            onScreen: r ? r.top >= 0 && r.bottom <= window.innerHeight : false,
        };
    };
    const scrollerOf = el => {
        const s = el?.closest('.settings-page');
        return {
            scrollTop: s ? s.scrollTop : null,
            scrollHeight: s ? s.scrollHeight : null,
            clientHeight: s ? s.clientHeight : null,
        };
    };
    const aboutIsOpen = () =>
        [...document.querySelectorAll('.settings-card .ref-acc-head')].some(
            h => h.textContent?.trim() === 'About' && h.getAttribute('aria-expanded') === 'true',
        );
    const read = () => {
        const el = document.getElementById(`problem-${id}`);
        const r = rect(el);
        return {
            rowFound: !!el,
            rowTop: r.top,
            rowBottom: r.bottom,
            viewportHeight: window.innerHeight,
            ...scrollerOf(el),
            aboutOpen: aboutIsOpen(),
            marked: !!el?.classList.contains('is-focused'),
            focused: !!el && document.activeElement === el,
            onScreen: r.onScreen,
        };
    };
    return new Promise(resolve => {
        const started = window.performance.now();
        const step = () => {
            const m = read();
            const waited = Math.round(window.performance.now() - started);
            if (m.onScreen || waited >= waitMs) resolve({ ...m, waitedMs: waited });
            else window.requestAnimationFrame(step);
        };
        step();
    });
}

/** Whether Details landed: About open, the row marked, focused and on screen. */
export function landed(m) {
    return m.aboutOpen && m.marked && m.focused && m.onScreen;
}

const num = v => (v === null ? 'none' : String(Math.round(v * 10) / 10));

/** The failure's words, with every number the measurement took. */
export function describeLanding(m, limitMs = SETTLE_LIMIT_MS) {
    const flags = `aboutOpen ${m.aboutOpen}, marked ${m.marked}, focused ${m.focused}, onScreen ${m.onScreen}`;
    const row = m.rowFound
        ? `row top ${num(m.rowTop)} bottom ${num(m.rowBottom)} of a ${num(m.viewportHeight)} px window`
        : `no row, in a ${num(m.viewportHeight)} px window`;
    const scroller = `scroller scrollTop ${num(m.scrollTop)} scrollHeight ${num(m.scrollHeight)} clientHeight ${num(m.clientHeight)}`;
    return `${flags}; ${row}; ${scroller}; waited ${m.waitedMs} ms, the settle limit is ${limitMs} ms`;
}
