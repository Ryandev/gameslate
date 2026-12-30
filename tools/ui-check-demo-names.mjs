/*
 * DEMO-41 in the demo page check (tools/ui-check-demo-page.mjs): the page plays Freedoom, so the
 * app's Inventory names its things as Freedoom does (mabelguide-idtech1 0.10.4, DOOM-18): the
 * marine's starting Handgun, never Doom's Pistol, and none of Doom's names on any slot.
 */

/* Doom's names of the weapons and keys, which Freedoom names otherwise */
const DOOM_ONLY =
    /^(Chainsaw|Pistol|Shotgun|Super Shotgun|Chaingun|Rocket Launcher|Plasma Rifle|BFG 9000|(Blue|Yellow|Red) (Keycard|Skull Key))( \(.*\))?$/;

const slotTitles = page =>
    page.$$eval('#app main .mm-mask-slot', els => els.map(e => e.getAttribute('title') ?? ''));

/** DEMO-41: Freedoom's names on the Inventory's slots. Leaves the Map on screen. */
export async function inventoryNamesShown(page, expect, dumpPage) {
    await page.click('[data-panel-tab="inventory"]');
    /* the slots are drawn from the first state, the title's included */
    const named = await page
        .waitForFunction(
            () =>
                [...document.querySelectorAll('#app main .mm-mask-slot')].some(e =>
                    (e.getAttribute('title') ?? '').startsWith('Handgun'),
                ),
            undefined,
            { timeout: 15000 },
        )
        .then(
            () => true,
            () => false,
        );
    const titles = await slotTitles(page);
    expect(named, `DEMO-41: the Inventory has no Handgun slot (${JSON.stringify(titles)})`);
    expect(
        !titles.some(t => DOOM_ONLY.test(t)),
        `DEMO-41: the Inventory shows Doom's names on Freedoom (${JSON.stringify(titles)})`,
    );
    if (!named || titles.some(t => DOOM_ONLY.test(t))) await dumpPage(page, 'inventory-names');
    await page.click('[data-panel-tab="map"]');
}
