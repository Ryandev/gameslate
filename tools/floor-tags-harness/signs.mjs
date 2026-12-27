/* What the floor-tags check reads off the page about each sign, and MAP-369 and MAP-541 held on it. */

/* boxes read from the browser are off by a fraction of a pixel */
const SUBPIXEL = 0.5;
export const hit = (a, b, slack = 0) =>
    a.l + slack < b.r && b.l + slack < a.r && a.t + slack < b.b && b.t + slack < a.b;

/** What stops sign `i`'s tap square: the others' tap areas and dots (a worded sign's dot under this
 * one's takes no tap and is covered already). */
const others = (signs, i) =>
    signs.flatMap((o, j) => {
        if (j === i) return [];
        return o.form !== 'mark' && hit(o.dot, signs[i].dot) ? [o.tap] : [o.tap, o.dot];
    });

/** Whether some 24 px square over the mark's dot is clear of `taken` and of the pins' middles. */
function hasRoom(mark, taken, pinMiddles) {
    const shifts = Array.from({ length: 17 }, (_, k) => k);
    return shifts.some(dx =>
        shifts.some(dy => {
            const [l, t] = [mark.dot.l - dx, mark.dot.t - dy];
            const square = { l, t, r: l + 24, b: t + 24 };
            return !taken.some(o => hit(square, o)) && !pinMiddles.some(m => hit(square, m));
        }),
    );
}

/** Each sign's tap area (the label and what its ::after reaches past it; a mark's label is the
 * square), its dot's box, and its form. */
export async function readSigns(page) {
    return page.locator('.map-floor-anchor').evaluateAll(els =>
        els.map(el => {
            const r = el.querySelector('.map-floor-label').getBoundingClientRect();
            const a = el.getBoundingClientRect();
            const [t, rt, bt, l] = (
                el.style.getPropertyValue('--tag-inset') || '-8px -8px -8px -8px'
            )
                .split(' ')
                .map(v => -parseFloat(v));
            const mark = el.dataset.labelForm === 'mark';
            const tap = mark
                ? { l: r.left, t: r.top, r: r.right, b: r.bottom }
                : { l: r.left - l, t: r.top - t, r: r.right + rt, b: r.bottom + bt };
            const cx = a.left + a.width / 2;
            const cy = a.top + a.height / 2;
            return {
                form: el.dataset.labelForm,
                tap,
                dot: { l: cx - 4, t: cy - 4, r: cx + 4, b: cy + 4 },
                arrow: window.getComputedStyle(el, '::before').content,
            };
        }),
    );
}

/** The middle of each pin drawn. */
export async function readPinMiddles(page) {
    return page.locator('.map-landmark').evaluateAll(els =>
        els
            .filter(el => el.getClientRects().length > 0 && el.firstElementChild)
            .map(el => {
                const r = el.firstElementChild.getBoundingClientRect();
                const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
                return { l: x, t: y, r: x, b: y };
            }),
    );
}

/** MAP-369, MAP-541: each mark has its arrow, and the tap square there is room for. Returns the
 * smallest square's side. */
export function checkMarks(signs, pinMiddles, ok) {
    /* a pin right under the mark's own dot is covered whatever the square */
    const awayFrom = mark => pinMiddles.filter(m => !hit(mark.dot, m));
    /* MAP-541: a mark's tap square is 24 px unless the other signs' tap areas and dots leave none free
     * over its dot, in the middle or off it */
    let smallest = Infinity;
    signs.forEach((a, i) => {
        if (a.form !== 'mark') return;
        const side = Math.min(a.tap.r - a.tap.l, a.tap.b - a.tap.t);
        smallest = Math.min(smallest, side);
        ok(
            side >= 24 - SUBPIXEL || !hasRoom(a, others(signs, i), awayFrom(a)),
            `MAP-541: sign ${i} is a mark with a ${Math.round(side)} px tap square where 24 px are free`,
        );
        ok(
            !awayFrom(a).some(m => hit(a.tap, m)),
            `MAP-541: sign ${i}'s tap square covers a pin's middle`,
        );
        ok(
            ['↑', '↓', '⤓', '⇄'].some(arrow => a.arrow.includes(arrow)),
            `MAP-369: sign ${i} is a mark that shows ${a.arrow}, not its arrow`,
        );
    });
    return smallest;
}
