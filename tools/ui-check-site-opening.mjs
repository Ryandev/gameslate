/** The front page's opening (docs/specs/site.md, SITE-01 and SITE-02), part of ui-check-site.mjs: its
 * first button, and the line under the headline, which is one line where there is room and never leaves
 * a word alone. `wide` and `tablet` say which layout `width` gets. */
export async function checkOpening(page, width, { wide, tablet }, expect) {
    const first = page.locator('.go .btn:visible').first();
    const button = await first.boundingBox();
    const says = ((await first.innerText()) ?? '').trim();
    expect(
        (wide ? says === 'Try it*' : /^(Try the demo\*|Watch the demo)$/.test(says)) &&
            button !== null &&
            /* on a phone the two pictures come first, one under the other */
            (!tablet || button.y + button.height <= page.viewportSize().height),
        `SITE-01: at ${width}px the first button is "${says}", at ${JSON.stringify(button)}`,
    );
    const seen = await page.evaluate(() => {
        const words = document.querySelector('.hero h1 + p').firstChild;
        const range = document.createRange();
        range.selectNodeContents(words);
        const lines = [...range.getClientRects()].map(r => r.width);
        return { lines, last: lines.at(-1) / Math.max(...lines) };
    });
    expect(
        wide ? seen.lines.length === 1 : seen.last > 0.5,
        `SITE-02: at ${width}px the line under the headline is ${seen.lines.length} lines, the last ${seen.last.toFixed(2)} of the widest`,
    );
}
