import { contrast } from './css-colour.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';
import { effectiveBackground } from './ui-check-ring-judge.mjs';

/* SETTINGS-870: with no AI set up, the Tabs page's link to one is read against its own card */
export async function checkSetUpLink(page, game, expect) {
    await openSettingsPage(page, 'tabs');
    const link = page.locator('.tabs-waiting a');
    await link.waitFor();
    const { ink, ground } = await link.evaluate(a => {
        const layers = [];
        for (let el = a; el; el = el.parentElement)
            layers.push(window.getComputedStyle(el).backgroundColor);
        return { ink: window.getComputedStyle(a).color, ground: layers };
    });
    const behind = effectiveBackground(ground);
    const ratio = behind === null ? 0 : contrast(ink, behind);
    expect(
        game,
        ratio >= 4.5,
        `SETTINGS-870: "Set up an AI" is ${ink} on ${behind}, ${ratio.toFixed(1)}:1`,
    );
}
