/* The demo's health and magic meters (yarn ui:demo; tools/ui-check-demo.mjs). */

/* Health and magic meters, from the pack's vital counter roles (tools/demo-session.mjs values) */
const DEMO_VITALS = {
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
};

export async function checkVitals(page, game, expect) {
    const want = DEMO_VITALS[game] ?? [];
    const meters = await page.$$eval('.vitals-strip [role="meter"]', els =>
        els.map(e => [e.getAttribute('aria-label'), e.getAttribute('aria-valuenow')]),
    );
    expect(
        game,
        JSON.stringify(meters) === JSON.stringify(want),
        `vital meters were ${JSON.stringify(meters)}`,
    );
}
