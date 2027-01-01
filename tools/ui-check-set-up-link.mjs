import { contrast } from './css-colour.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';
import { effectiveBackground } from './ui-check-ring-judge.mjs';

/* SETTINGS-870: with no AI set up, the Tabs page's link to one is read against its own card */
export async function checkSetUpLink(page, game, expect) {
    await openSettingsPage(page, 'tabs');
    const link = page.locator('.tabs-waiting a');
    await link.waitFor();
    const { ink, own, ground } = await link.evaluate(a => {
        const layers = [];
        for (let el = a; el; el = el.parentElement)
            layers.push(window.getComputedStyle(el).backgroundColor);
        /* as the browser would draw it with no sheet: readable on a dark page in some, and not the app's */
        const bare = a.cloneNode(true);
        bare.style.setProperty('color', 'revert', 'important');
        a.after(bare);
        const own = window.getComputedStyle(bare).color;
        bare.remove();
        return { ink: window.getComputedStyle(a).color, own, ground: layers };
    });
    const behind = effectiveBackground(ground);
    const ratio = behind === null ? 0 : contrast(ink, behind);
    expect(
        game,
        ink !== own,
        `SETTINGS-870: "Set up an AI" is in the browser's own colour, ${ink}`,
    );
    expect(
        game,
        ratio >= 4.5,
        `SETTINGS-870: "Set up an AI" is ${ink} on ${behind}, ${ratio.toFixed(1)}:1`,
    );
}
