/* The demo's health and magic meters (yarn ui:demo; tools/ui-check-demo.mjs). */
import { openPanel } from './ui-check-nav.mjs';

/* Health and magic meters, from the pack's vital counter roles (tools/demo-session.mjs values) */
const DEMO_VITALS = {
    /* Mario's power meter, 6 of 8 wedges */
    'super-mario-64': [['Power', '75']],
    'ship-of-harkinian': [
        ['Health', '85'],
        ['Magic', '100'],
    ],
    '2ship2harkinian': [
        ['Health', '75'],
        ['Magic', '80'],
    ],
    /* the idtech1 plugin's health counter has the role too; armour isn't a vital */
    doom: [['Health', '100']],
    /* the demo's 5.75 of 8 hearts and 12 of 16 magic (tools/demo-session.mjs, wwFrame) */
    'wind-waker': [
        ['Hearts', '72'],
        ['Magic', '75'],
    ],
};

/* Health and magic show with the items only (the maintainer, 2026-12-09): none on the map. */
export async function checkVitals(page, game, expect) {
    await openPanel(page, 'Map');
    const onMap = await page.locator('.vitals-strip').count();
    expect(game, onMap === 0, 'health and magic shown on the map, not only with the items');
    const hasItems = await page.locator('[data-panel-tab="inventory"]').count();
    if (!hasItems) return;
    await openPanel(page, 'Inventory');
    const want = DEMO_VITALS[game] ?? [];
    const meters = await page.$$eval('.vitals-strip [role="meter"]', els =>
        els.map(e => [e.getAttribute('aria-label'), e.getAttribute('aria-valuenow')]),
    );
    expect(
        game,
        JSON.stringify(meters) === JSON.stringify(want),
        `vital meters were ${JSON.stringify(meters)}`,
    );
    await openPanel(page, 'Map');
}
