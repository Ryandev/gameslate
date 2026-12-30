/* Offline check of Settings → Share with another device's network switch
 * (docs/specs/network-access.md; ui-check-specs.mjs runs it) against the demo's own PC, which
 * starts with the switch off, as every GameSlate does; the page is on 127.0.0.1, this computer. How
 * the page is worked is ui-check-add-device.mjs. `expect(game, ok, message)` records a failure. */

import { openSettingsPage } from './ui-check-nav.mjs';

const MIN_TOUCH_PX = 44;
const LABEL = 'Let other devices on this network connect';

/** What Share holds now, measured in the page. */
async function measureShare(share) {
    return share.evaluate(el => {
        const sw = el.querySelector('[role="switch"]');
        return {
            switchHeight: sw ? sw.getBoundingClientRect().height : 0,
            switchOn: sw?.getAttribute('aria-checked') === 'true',
            help: el.querySelector('.share-i') !== null,
            add: [...el.querySelectorAll('button')].some(
                b => b.textContent?.trim() === 'Add a device',
            ),
            text: el.textContent ?? '',
        };
    });
}

/** The address of Add a device's QR code, as the page writes it; the page is left at Share. */
async function addressShown(page, share) {
    await share.getByRole('button', { name: 'Add a device' }).click();
    const address = page.locator('.add-view .add-address');
    await address.waitFor({ timeout: 10_000 });
    const text = (await address.textContent())?.trim() ?? '';
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    /* the code just made waits its 15 minutes: cancelled, so the checks after find none */
    await share.getByRole('button', { name: 'Cancel', exact: true }).click();
    return text;
}

/** NETWORK-09, 10, 44, PAIRING-05: off, Share is the switch and its line, and no way to add a
 * device; on, Add a device's address is the PC's own on the network, not this page's localhost;
 * off again, it goes; a refusal reads in the warning red. */
export async function checkNetworkSwitch(page, game, expect) {
    /* the checks before may have left Settings (the report sheet's Escape) */
    const card = await openSettingsPage(page, 'share');
    const share = card.locator('.share-page');
    const toggle = share.getByRole('switch', { name: LABEL });
    await toggle.waitFor();

    const off = await measureShare(share);
    expect(
        game,
        !off.switchOn,
        'the demo PC lets other devices in before anyone asked',
    ); /* NETWORK-01 */
    expect(
        game,
        !off.add && !off.help,
        'Share offers to add a device while none can connect',
    ); /* NETWORK-09 */
    expect(
        game,
        off.switchHeight >= MIN_TOUCH_PX,
        `the network switch is ${off.switchHeight}px tall, under a touch's ${MIN_TOUCH_PX}`,
    ); /* NETWORK-09 */
    expect(
        game,
        /Turn this on to use GameSlate on a phone or tablet/.test(off.text),
        'Share does not say what turning it on is for',
    ); /* NETWORK-44 */

    await toggle.click();
    await share.getByRole('button', { name: 'Add a device' }).waitFor({ timeout: 10_000 });
    const on = await measureShare(share);
    expect(game, on.switchOn, "the switch doesn't show on once tapped"); /* NETWORK-09 */
    expect(
        game,
        on.help && /Turn this off on public Wi-Fi/.test(on.text),
        'no public Wi-Fi line under the switch',
    ); /* NETWORK-44 */
    const url = await addressShown(page, share);
    /* the PC's address, or its .local name on a machine with no home address: never localhost */
    expect(
        game,
        /^http:\/\/([a-z0-9-]+\.local|(?!127\.)\d+(\.\d+){3}):\d+$/.test(url),
        `Add a device's address is "${url}", not the PC's on the network`,
    ); /* NETWORK-10, PAIRING-05 */

    await toggle.click();
    await share.getByRole('button', { name: 'Add a device' }).waitFor({ state: 'detached' });
    const back = await measureShare(share);
    expect(game, !back.switchOn && !back.add, 'turning it off left Add a device'); /* NETWORK-09 */

    /* a failed change (here an answer the page can't read: a 4xx would count as a page error)
     * reads in the warning red, not the note's ink */
    const refuse = route =>
        route.request().method() === 'POST'
            ? route.fulfill({
                  status: 200,
                  contentType: 'application/json',
                  body: JSON.stringify({ error: 'refused for the check' }),
              })
            : route.fallback();
    await page.route('**/api/network', refuse);
    await toggle.click();
    const alert = share.getByRole('alert');
    await alert.waitFor({ timeout: 10_000 });
    const ink = await alert.evaluate(el => window.getComputedStyle(el).color);
    const [r, g, bl] = (ink.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    expect(
        game,
        r > g + 40 && r > bl + 40,
        `the switch's refusal is in ${ink}, not the warning red`,
    ); /* NETWORK-09 */
    await page.unroute('**/api/network', refuse);
}
