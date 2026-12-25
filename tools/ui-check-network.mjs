/* Offline check of Settings → Share with another device's network switch
 * (docs/specs/network-access.md; ui-check-specs.mjs runs it). The demo's PC starts with the
 * switch off, as every GameSlate does; the page is on 127.0.0.1, this computer.
 * `expect(game, ok, message)` records a failure. */

import { luminance } from './css-colour.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const MIN_TOUCH_PX = 44;
const LABEL = 'Let other devices on this network connect';

/** What Share holds now, measured in the page. */
async function measureShare(share) {
    return share.evaluate(el => {
        const sw = [...el.querySelectorAll('button')].find(b =>
            b.textContent?.includes('Let other devices on this network connect'),
        );
        const note = el.querySelector('.network-note');
        const noteStyle = note ? window.getComputedStyle(note) : null;
        const shown = n => n !== null && n.getClientRects().length > 0;
        return {
            switchHeight: sw ? sw.getBoundingClientRect().height : 0,
            switchOn: sw?.querySelector('.chk.on') !== null && sw !== undefined,
            noteText: shown(note) ? (note?.textContent ?? '') : '',
            noteBg: noteStyle?.backgroundColor ?? '',
            noteInk: noteStyle?.color ?? '',
            qr: [...el.querySelectorAll('button')].some(
                b => b.textContent?.trim() === 'Show QR code',
            ),
            text: el.textContent ?? '',
        };
    });
}

/** NETWORK-09, 10, 13, PAIRING-05: off, Share is the switch and its note, no QR code; on, the
 * QR code's link is the landing page on the PC's .local name, not this page's localhost; off again, the QR code goes; a refusal
 * reads in the warning red. */
export async function checkNetworkSwitch(page, game, expect) {
    const card = page.locator('.settings-card', {
        has: page.locator('.ref-acc-title', { hasText: /^Share with another device$/ }),
    });
    /* the checks before may have left Settings (the report sheet's Escape) */
    if ((await card.count()) === 0) await openSettingsPage(page);
    await card.waitFor({ timeout: 5000 });
    const head = card.locator('> .ref-acc-head');
    const wasOpen = (await head.getAttribute('aria-expanded')) === 'true';
    if (!wasOpen) await head.click();
    const share = card.locator('.share-section');
    const toggle = share.getByRole('button', { name: LABEL });
    await toggle.waitFor();

    const off = await measureShare(share);
    expect(
        game,
        !off.switchOn,
        'the demo PC lets other devices in before anyone asked',
    ); /* NETWORK-01 */
    expect(
        game,
        !off.qr,
        'Share offers a QR code while no other device can connect',
    ); /* NETWORK-09 */
    expect(
        game,
        off.switchHeight >= MIN_TOUCH_PX,
        `the network switch is ${off.switchHeight}px tall, under a touch's ${MIN_TOUCH_PX}`,
    ); /* NETWORK-09 */
    expect(
        game,
        /public Wi-Fi/.test(off.noteText) && /turn this off there/.test(off.noteText),
        'no public Wi-Fi line under the switch',
    ); /* NETWORK-13 */
    expect(
        game,
        off.noteBg !== '' && luminance(off.noteBg) < 0.1 && luminance(off.noteInk) > 0.4,
        `the switch's note isn't light text on a dark plate (${off.noteInk} on ${off.noteBg})`,
    ); /* NETWORK-13 */

    await toggle.click();
    await share.getByRole('button', { name: 'Show QR code' }).waitFor({ timeout: 10_000 });
    const on = await measureShare(share);
    expect(game, on.switchOn, "the switch doesn't show on once tapped"); /* NETWORK-09 */
    await share.getByRole('button', { name: 'Show QR code' }).click();
    const sheet = page.getByRole('dialog', { name: 'Share with another device' });
    await sheet.waitFor();
    const url = (await sheet.locator('.share-url').textContent())?.trim() ?? '';
    /* never this page's localhost: the landing page on the PC's .local name */
    expect(
        game,
        /^http:\/\/[a-z0-9.-]+\.local:\d+\/$/.test(url),
        `the QR code's link is "${url}", not the landing page on the PC's .local name`,
    ); /* NETWORK-10, PAIRING-05 */
    /* its ✕, not Escape: Escape leaves Settings too */
    await sheet.getByRole('button', { name: 'Close' }).click();

    await toggle.click();
    await share.getByRole('button', { name: 'Show QR code' }).waitFor({ state: 'detached' });
    const back = await measureShare(share);
    expect(game, !back.switchOn && !back.qr, 'turning it off left the QR code'); /* NETWORK-09 */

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
    if (!wasOpen) await head.click();
}
