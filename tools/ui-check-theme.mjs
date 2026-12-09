/**
 * A game's theme recolours the shell, never what a colour means: the health meter stays red.
 * Why: the first theme turned SoH's health bar green (2026-12-09).
 * `expect(game, ok, message)` records a failure, as in ui-check-demo.mjs.
 */
export async function checkTheme(page, game, expect) {
    const style = (el, prop) => el.ownerDocument.defaultView.getComputedStyle(el)[prop];
    const health = page.locator('.vital-health .vital-fill');
    if (await health.count()) {
        const fill = await health.first().evaluate(style, 'backgroundColor');
        expect(game, fill === 'rgb(200, 62, 43)', `health meter recoloured by the theme (${fill})`);
    }
    if (game === 'ship-of-harkinian') {
        const accent = await page
            .locator('html')
            .evaluate(el =>
                el.ownerDocument.defaultView
                    .getComputedStyle(el)
                    .getPropertyValue('--accent')
                    .trim(),
            );
        expect(game, accent === '#2f6b3a', `the pack's theme isn't applied (--accent ${accent})`);
    }
}
