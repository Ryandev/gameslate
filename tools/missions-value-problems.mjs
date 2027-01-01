/*
 * What the Missions pictures check (ui-check-missions-pictures.mjs) reads and asks of a list that is
 * only values, beside one whose rows have a status and one with a very long heading (MISSIONS-77).
 */
const TOLERANCE_PX = 1.5;
/* the least space between a heading and a line beside it */
const BESIDE_PX = 8;

/* runs in the page */
export function measureLists() {
    const box = el => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
    };
    const lines = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
    };
    /* how far an element's words go past the right of what its parent has room for */
    const past = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const room = el.parentElement.getBoundingClientRect().right;
        const padding = parseFloat(window.getComputedStyle(el.parentElement).paddingRight);
        return Math.max(...[...range.getClientRects()].map(r => r.right)) - (room - padding);
    };
    return {
        lists: [...document.querySelectorAll('.goal-section')].map(list => {
            const [title, line] = [...list.querySelectorAll('.sec-kicker > span')];
            return {
                title: title && { box: box(title), lines: lines(title), past: past(title) },
                line: line ? box(line) : null,
                rows: [...list.querySelectorAll('.goal-item')].map(row => ({
                    opacity: window.getComputedStyle(row).opacity,
                    marks: row.querySelectorAll('.bomber-badge').length,
                })),
            };
        }),
    };
}

const near = (a, b) => Math.abs(a - b) <= TOLERANCE_PX;
const failed = checks => checks.filter(([bad]) => bad).map(([, message]) => message);

/* MISSIONS-77: no heading runs out of its box; on a phone the long one had to break to stay in it */
function longProblems(lists, wide) {
    const long = lists.at(-1);
    return [
        [
            lists.some(h => h.title.past > TOLERANCE_PX),
            'MISSIONS-77: a heading runs out of its box',
        ],
        [
            !wide && long.title.lines < 2 && long.title.past <= TOLERANCE_PX,
            'MISSIONS-77: the long heading fits, so nothing was asked',
        ],
    ];
}

/* MISSIONS-77: a value has no mark and is not dimmed, beside a done row that has both. A heading of two
 * words keeps to one line, its sentence beside it with a space between or under it, and one too long
 * for the screen breaks inside its box */
export function valueProblems(m, wide) {
    const [best, levels, long] = m.lists;
    const shown = best?.title && best.line && levels?.title && levels.line && long?.title;
    if (!shown || best.rows.length !== 2 || levels.rows.length !== 2)
        return ['MISSIONS-77: the three lists were not drawn'];
    const [done, partial] = levels.rows;
    const under = h => h.line.top >= h.title.box.bottom - 1;
    const beside = h =>
        near(h.line.top, h.title.box.top) && h.line.left - h.title.box.right >= BESIDE_PX;
    return failed([
        [best.rows.some(r => r.marks > 0), 'MISSIONS-77: a value has a mark'],
        [best.rows.some(r => r.opacity !== '1'), 'MISSIONS-77: a value is dimmed'],
        [done.marks !== 1 || partial.marks !== 1, 'MISSIONS-77: a row with a status lost its mark'],
        [!(Number(done.opacity) < 1), 'MISSIONS-77: a done row is no longer dimmed'],
        [best.title.lines !== 1, `MISSIONS-77: the heading takes ${best.title.lines} lines`],
        [
            wide ? !beside(best) : !under(best),
            `MISSIONS-77: the sentence is not ${wide ? 'beside' : 'under'} its heading`,
        ],
        [!beside(levels), 'MISSIONS-77: a short line is not beside its heading'],
        ...longProblems(m.lists, wide),
        [m.overflowX > 0, 'MISSIONS-77: the page is wider than the screen'],
    ]);
}
