/*
 * What the page of a device that isn't let in must look like (PAIRING-131, 134, 135). Pure: it
 * judges the numbers `ui-check-unpaired.mjs` measures in the page, so
 * tests/ui-check-unpaired.test.ts can feed it made-up ones. `expect(label, ok, message)` records
 * a failure.
 */

import { contrast } from './css-colour.mjs';

export const MIN_TOUCH_PX = 44;
/* iOS zooms the page into a field whose text is smaller */
export const MIN_FIELD_TEXT_PX = 16;
export const WCAG_AA_TEXT = 4.5;
/* the maintainer: "some vertical padding between the accordian and subtext" */
export const MIN_HELP_GAP_PX = 28;
/* a half pixel each side of a centre, and rounding */
const CENTRE_SLACK_PX = 1.5;

/** In the page: the card, each thing in it, and how far the page scrolls, from its top. */
export function measureCard() {
    const main = document.querySelector('main.door-page');
    const card = main?.querySelector('.door-card');
    if (!main || !card) return null;
    main.scrollTop = 0;
    const box = r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    const boxOf = el => box(el.getBoundingClientRect());
    /* the words themselves, not the block that holds them */
    const wordsOf = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return box(range.getBoundingClientRect());
    };
    const middles = [...card.querySelectorAll('.code-entry, .unpaired-go, img')].map(boxOf);
    const lines = [...card.querySelectorAll('h1, .unpaired-name, label')].map(wordsOf);
    /* each element, and each run of words, which can stick out of the element that holds it */
    const parts = [...card.querySelectorAll('*')].map(boxOf);
    const walk = document.createTreeWalker(card, window.NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
        const words = wordsOf(walk.currentNode);
        /* a space at a line's end is drawn nowhere, and measures 0 at 0 */
        if (words.right > words.left) parts.push(words);
    }
    const top = boxOf(card).top;
    main.scrollTop = main.scrollHeight;
    const bottom = boxOf(card).bottom;
    main.scrollTop = 0;
    return {
        width: window.innerWidth,
        height: window.innerHeight,
        page: boxOf(main),
        card: boxOf(card),
        centred: [...middles, ...lines],
        left: Math.min(...parts.map(p => p.left)),
        right: Math.max(...parts.map(p => p.right)),
        scrollsSideways: main.scrollWidth > main.clientWidth,
        taller: main.scrollHeight > main.clientHeight,
        topAtStart: top,
        bottomAtEnd: bottom,
    };
}

/** PAIRING-135: in the middle, or from its top and scrolled to its end; never off sideways. */
export function judgeCard(label, n, expect) {
    const { page, card, width, height } = n;
    expect(
        label,
        page.left === 0 && page.top === 0 && page.right === width && page.bottom === height,
        `the page is ${JSON.stringify(page)}, not the whole ${width}×${height} screen`,
    );
    const off = b => Math.abs((b.left + b.right) / 2 - width / 2);
    const worst = Math.max(...[card, ...n.centred].map(off));
    expect(label, card.left >= 0 && card.right <= width, `its column is off the ${width}px screen`);
    expect(label, worst <= CENTRE_SLACK_PX, `something is ${worst}px off the middle, across`);
    expect(
        label,
        n.left >= card.left - CENTRE_SLACK_PX &&
            n.right <= card.right + CENTRE_SLACK_PX &&
            !n.scrollsSideways,
        `it runs from ${n.left} to ${n.right}px, its column ${card.left} to ${card.right}px`,
    );
    if (n.taller) {
        expect(label, n.topAtStart >= 0, `its top is cut off, at ${n.topAtStart}px`);
        expect(label, n.bottomAtEnd <= height, `its end is cut off, at ${n.bottomAtEnd}px`);
        return;
    }
    const down = Math.abs((card.top + card.bottom) / 2 - height / 2);
    expect(label, down <= CENTRE_SLACK_PX, `it is ${down}px off the middle, down`);
}

/** In the page: the hint, the eight boxes, what they show, the field over them, Pair with its
 * colours, and the help. */
export function measureForm() {
    const size = el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const find = selector => document.querySelector(selector);
    const field = find('.code-entry input');
    const go = find('.unpaired-form button');
    const boxes = [...document.querySelectorAll('.code-box')];
    /* the browser's own colour maths (a color-mix) as the plain rgb it paints */
    const painted = colour => {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.fillStyle = colour;
        ctx.fillRect(0, 0, 1, 1);
        return `rgb(${[...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(', ')})`;
    };
    const accent = painted(
        window.getComputedStyle(document.documentElement).getPropertyValue('--accent'),
    );
    const goStyle = window.getComputedStyle(go);
    return {
        hint: size(find('.unpaired-form label')),
        boxes: boxes.map(size),
        shown: boxes.map(b => b.textContent).join(''),
        marked: boxes.flatMap((b, i) =>
            painted(window.getComputedStyle(b).borderTopColor) === accent ? [i] : [],
        ),
        field: size(field),
        fieldTextPx: parseFloat(window.getComputedStyle(field).fontSize),
        fieldOpacity: parseFloat(window.getComputedStyle(field).opacity),
        go: size(go),
        goInk: painted(goStyle.color),
        goGround: painted(goStyle.backgroundColor),
        help: size(find('.unpaired-help')),
    };
}

const highEnough = b => b.bottom - b.top >= MIN_TOUCH_PX;
const near = (a, b) => Math.abs(a - b) <= CENTRE_SLACK_PX;

/** PAIRING-131: eight boxes in a line, two groups of four, as wide as the help. */
function judgeBoxes(label, { boxes, field, help }, expect) {
    const gaps = boxes.slice(1).map((b, i) => b.left - boxes[i].right);
    const [middle] = gaps.splice(3, 1);
    expect(
        label,
        boxes.length === 8 && boxes.every(b => b.top === boxes[0].top) && gaps.every(g => g > 0),
        `its ${boxes.length} boxes aren't eight in one line, apart`,
    );
    expect(label, middle > Math.max(...gaps), `no gap after the fourth box (${middle}px)`);
    const [first, last] = [boxes[0], boxes[boxes.length - 1]];
    expect(
        label,
        near(first.left, help.left) && near(last.right, help.right),
        `the boxes run from ${first.left} to ${last.right}px, the help ${help.left} to ${help.right}px`,
    );
    expect(label, boxes.every(highEnough), 'a box is under 44 px high');
    expect(
        label,
        near(field.left, first.left) && near(field.right, last.right) && highEnough(field),
        `the field ${JSON.stringify(field)} doesn't cover its boxes`,
    );
}

/** PAIRING-131, 134: the hint, the boxes and Pair one under the other, one width; the help set off. */
export function judgeForm(label, n, expect) {
    const { hint, boxes, go, help, goInk, goGround, fieldTextPx, fieldOpacity } = n;
    judgeBoxes(label, n, expect);
    expect(label, hint.bottom <= boxes[0].top, `the hint ends at ${hint.bottom}px, in the boxes`);
    expect(
        label,
        go.top >= boxes[0].bottom && near(go.left, help.left) && near(go.right, help.right),
        `Pair ${JSON.stringify(go)} is not under the boxes at their width`,
    );
    expect(label, highEnough(go), 'Pair is under 44 px high');
    const reads = contrast(goInk, goGround);
    expect(label, reads >= WCAG_AA_TEXT, `Pair reads at ${reads.toFixed(2)}:1`);
    expect(label, fieldTextPx >= MIN_FIELD_TEXT_PX, `the field's text is ${fieldTextPx}px`);
    expect(
        label,
        fieldOpacity === 1,
        `the field's opacity is ${fieldOpacity}: iOS won't paste in it`,
    );
    const gap = help.top - go.bottom;
    expect(label, gap >= MIN_HELP_GAP_PX, `the help is ${gap}px under Pair`);
}

/** In the page, with an answer open: the phrases in it that break over a line they would fit on, at
 * any width of the page down to `narrowest`, and how many it holds. */
export function measurePhrases({ phrases, narrowest }) {
    const card = document.querySelector('.door-card');
    const start = card.offsetWidth;
    const held = [];
    const walk = document.createTreeWalker(
        document.querySelector('.unpaired-answer'),
        window.NodeFilter.SHOW_TEXT,
    );
    while (walk.nextNode())
        for (const phrase of phrases) {
            const at = walk.currentNode.data.indexOf(phrase);
            if (at < 0) continue;
            const range = document.createRange();
            range.setStart(walk.currentNode, at);
            range.setEnd(walk.currentNode, at + phrase.length);
            held.push({ phrase, range, line: walk.currentNode.parentElement.closest('p, li') });
        }
    /* each phrase's own width, where there is room for any of them */
    card.style.cssText = 'width: 2000px; max-width: none';
    for (const h of held) h.needs = h.range.getBoundingClientRect().width;
    const broken = new Set();
    for (let width = start; width >= narrowest; width--) {
        card.style.cssText = `max-width: ${width}px`;
        for (const { phrase, range, line, needs } of held) {
            if (line.getBoundingClientRect().width < needs + 1) continue;
            const tops = new Set([...range.getClientRects()].map(r => Math.round(r.top)));
            if (tops.size > 1) broken.add(phrase);
        }
    }
    card.style.cssText = '';
    return { held: held.map(h => h.phrase), broken: [...broken] };
}

/** PAIRING-134: the answer holds `phrases`, and none breaks over a line. */
export function judgePhrases(label, phrases, n, expect) {
    expect(
        label,
        phrases.join() === n.held.join(),
        `the answer holds "${n.held.join('", "')}", not "${phrases.join('", "')}"`,
    );
    expect(label, n.broken.length === 0, `"${n.broken.join('", "')}" breaks over a line`);
}
