/*
 * MISSIONS-75, MISSIONS-76: the Next card's picture of a whole place, measured in pixels: what is
 * drawn for the player fills its part of the card, stands clear of the words and isn't shaded. Run by
 * missions-taps.mjs, whose page (missions-taps-entry.mjs) mounts it, so it is measured in Chromium
 * and WebKit. The made-up floor is pure green, a colour nothing else on the card has.
 */

/* the made-up floors: both mostly margin, one with a second room the player hasn't found */
const FLOORS = { cut: 'rooms not all found', whole: 'nothing held back' };
/* the drawn room is as wide as it is high: this share of the picture's shorter side, at least */
const LEAST_FILL = 0.6;
/* of 255, over the drawn room's pixels: the shade that hid it left about 40 */
const LEAST_GREEN = 200;

const WORDS_AWAY = '.guide-next > :not(.step-pic) { visibility: hidden !important; }';

/* runs in the page: where the green is in a picture of the card, and how bright */
async function greenIn({ shot, scale }) {
    const img = new window.Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const draw = canvas.getContext('2d', { willReadFrequently: true });
    draw.drawImage(img, 0, 0);
    const { data } = draw.getImageData(0, 0, img.width, img.height);
    const box = { left: Infinity, top: Infinity, right: 0, bottom: 0 };
    let [count, sum] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        if (g < r + 12 || g < b + 12) continue;
        const [x, y] = [(i / 4) % img.width, Math.floor(i / 4 / img.width)];
        box.left = Math.min(box.left, x / scale);
        box.right = Math.max(box.right, (x + 1) / scale);
        box.top = Math.min(box.top, y / scale);
        box.bottom = Math.max(box.bottom, (y + 1) / scale);
        count += 1;
        sum += g;
    }
    return count === 0 ? null : { box, green: sum / count };
}

/* runs in the page: the picture's box and the words', from the card's own corner */
function cardBoxes() {
    const card = document.querySelector('.guide-next');
    const at = card.getBoundingClientRect();
    const box = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = (el.matches('.step-pic') ? el : range).getBoundingClientRect();
        return {
            left: r.left - at.left,
            right: r.right - at.left,
            top: r.top - at.top,
            bottom: r.bottom - at.top,
        };
    };
    const pic = card.querySelector('.step-pic');
    return {
        pic: pic && box(pic),
        words: [...card.children].filter(e => !e.matches('.step-pic')).map(box),
    };
}

const overlaps = (a, b) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** What is wrong with one card, a line each; `wide`: the words stand beside the picture. */
export function wholeProblems({ pic, words, found }, wide) {
    if (!pic || !found) return ['MISSIONS-75: nothing of the place is drawn on the Next card'];
    const { box, green } = found;
    const [w, h] = [box.right - box.left, box.bottom - box.top];
    /* on a wide card the words have its left half */
    const side = Math.min((pic.right - pic.left) * (wide ? 0.4 : 1), pic.bottom - pic.top);
    const out = [];
    if (Math.max(w, h) < LEAST_FILL * side)
        out.push(
            `MISSIONS-75: the drawn room is ${Math.round(w)} x ${Math.round(h)}px of ${Math.round(side)}px`,
        );
    if (words.some(word => overlaps(word, box)))
        out.push('MISSIONS-76: the words stand over the place');
    if (green < LEAST_GREEN)
        out.push(`MISSIONS-76: the place is shaded to ${Math.round(green)} of 255`);
    return out;
}

/** Both floors on the page's layout, in the page missions-taps.mjs has open. */
export async function wholePlaceProblems(page, wide) {
    const out = [];
    for (const [floor, what] of Object.entries(FLOORS)) {
        await page.evaluate(f => window.mountWholePlace(f), floor);
        /* the floor's drawing is asked for after the page draws; one that never comes is reported below */
        await page
            .waitForSelector('.guide-next .step-pic-place', { timeout: 20_000 })
            .catch(() => undefined);
        const card = page.locator('.guide-next');
        /* without the words: Chromium edges its letters in colour, green among them */
        const shot = (await card.screenshot({ style: WORDS_AWAY })).toString('base64');
        const boxes = await page.evaluate(cardBoxes);
        const scale = await page.evaluate(() => window.devicePixelRatio);
        const found = await page.evaluate(greenIn, { shot, scale });
        out.push(...wholeProblems({ ...boxes, found }, wide).map(p => `${what}: ${p}`));
    }
    return out;
}
