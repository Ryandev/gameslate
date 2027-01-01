/* What a page of the manual measures, for tools/ui-check-manual.mjs. */

/** What a page of the manual measures, run in the browser. */
export function pageMetrics() {
    const pageEl = document.querySelector('.ref-page');
    const fig = pageEl.querySelector('.pad-figure')?.getBoundingClientRect();
    const box = pageEl.getBoundingClientRect();
    return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        figureFits: fig ? fig.left >= box.left - 1 && fig.right <= box.right + 1 : true,
        cards: pageEl.querySelectorAll('.person-card').length,
        marks: [...pageEl.querySelectorAll('.screen-mark')].map(m => {
            const r = m.getBoundingClientRect();
            const f = pageEl.querySelector('.screen-picture').getBoundingClientRect();
            return r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1;
        }),
        markColours: (() => {
            const m = pageEl.querySelector('.screen-mark');
            if (!m) return null;
            const st = window.getComputedStyle(m);
            return { disc: st.backgroundColor, ring: st.borderTopColor, figure: st.color };
        })(),
        pictureShape: (() => {
            const r = pageEl.querySelector('.screen-picture')?.getBoundingClientRect();
            return r ? r.width / r.height : 0;
        })(),
        unnumbered: pageEl.querySelectorAll('.screen-callout.is-unplaced').length,
        moves: pageEl.querySelectorAll('.move-card').length,
        movesHeld: pageEl.querySelectorAll('.move-card.is-held').length,
        obstacles: pageEl.querySelectorAll('.obstacle-card').length,
        obstaclesHeld: pageEl.querySelectorAll('.obstacle-card.is-held').length,
        open: pageEl.querySelectorAll('.obstacle-card .move-cast').length,
        ctl: pageEl.querySelectorAll('.ctl-card').length,
        ctlHeld: pageEl.querySelectorAll('.ctl-card.is-held').length,
        lines: pageEl.querySelectorAll('.pad-figure [data-line]').length,
        pageWidth: pageEl.clientWidth,
        names: [...pageEl.querySelectorAll('.actor-tile-name')]
            .filter(n => !/\s/.test(n.textContent))
            .map(n => {
                const range = document.createRange();
                range.selectNodeContents(n);
                /* a name is drawn in several elements, each a box of its own: a line is a height they share */
                const tops = [...range.getClientRects()].map(box => Math.round(box.top));
                return { word: n.textContent, lines: new Set(tops).size };
            }),
        chip: (() => {
            const c = pageEl.querySelector('.actor-chip[aria-pressed="true"]');
            return c ? window.getComputedStyle(c).backgroundColor : null;
        })(),
        lede: (() => {
            const l = pageEl.querySelector('.ref-lede');
            return l ? window.getComputedStyle(l).fontStyle : null;
        })(),
        touch: [...pageEl.querySelectorAll('.reveal-btn, .guide-act, .ctl-card summary')].map(t => {
            const r = t.getBoundingClientRect();
            const card = t.matches('summary')
                ? t.closest('.ctl-card')?.getBoundingClientRect()
                : null;
            return {
                what: t.className || t.tagName,
                h: Math.round(r.height),
                fills: card ? r.width >= card.width - 2 : true,
            };
        }),
        pageHeight: pageEl.scrollHeight,
        tiles: pageEl.querySelectorAll('.actor-tile').length,
        tilesHeld: pageEl.querySelectorAll('.actor-tile-blank.is-unseen').length,
        arrows: pageEl.querySelectorAll('.move-card [aria-label="sequence"]').length,
        held: pageEl.querySelectorAll('.person-card.is-held').length,
        heldHasImage: pageEl.querySelectorAll('.person-card.is-held img').length,
        text: pageEl.textContent,
    };
}

/** The measures of a note, a folded card's arrow and the Castle row's words (REFMAN-48..50). */
export function noteMetrics() {
    const pageEl = document.querySelector('.ref-page');
    return {
        note: (() => {
            const n = pageEl.querySelector('.mm-song-effect');
            if (!n) return null;
            const st = window.getComputedStyle(n);
            const para = n.parentElement.querySelector(':scope > p:not(.mm-song-effect)');
            return {
                size: st.fontSize,
                color: st.color,
                paragraph: para ? window.getComputedStyle(para).fontSize : null,
            };
        })(),
        arrow: (() => {
            const sum = pageEl.querySelector('details.ctl-card > summary');
            if (!sum) return null;
            /* no glide, so the open state reads at once */
            const still = document.createElement('style');
            still.textContent = '*, ::after { transition: none !important; }';
            document.head.append(still);
            const at = () => window.getComputedStyle(sum, '::after');
            const closed = at().transform;
            sum.parentElement.open = true;
            const open = at().transform;
            sum.parentElement.open = false;
            return { content: at().content, closed, open };
        })(),
        openWords: (() => {
            const w = pageEl.querySelector('.obstacle-card .open-words');
            const t = pageEl.querySelector('.obstacle-card .move-head h4');
            return w && t
                ? { w: w.getBoundingClientRect().width, titleH: t.getBoundingClientRect().height }
                : null;
        })(),
    };
}
