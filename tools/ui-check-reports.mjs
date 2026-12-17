/* Offline check of Settings → About → Report a problem (docs/specs/reports.md; ui-check-specs.mjs
 * runs it). `expect(game, ok, message)` records a failure. */

const MIN_TOUCH_PX = 44;
const MIN_TEXT_PX = 120;

/** REPORTS-01: the sheet shows the whole report, its buttons are touch-sized, and opening it sends nothing. */
export async function checkReportSheet(page, game, expect) {
    const posts = [];
    const onRequest = req => {
        if (req.method() === 'POST' && req.url().includes('/api/problems/reported'))
            posts.push(req.url());
    };
    page.on('request', onRequest);
    const about = page.locator('.settings-card', {
        has: page.locator('.ref-acc-title', { hasText: /^About$/ }),
    });
    const head = about.locator('> .ref-acc-head');
    const wasOpen = (await head.getAttribute('aria-expanded')) === 'true';
    if (!wasOpen) await head.click();
    const open = about.getByRole('button', { name: 'Report a problem' });
    await open.scrollIntoViewIfNeeded();
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Report a problem' });
    await sheet.waitFor();
    const s = await sheet.evaluate(el => {
        const text = el.querySelector('textarea.problem-text');
        const height = n => n.getBoundingClientRect().height;
        return {
            textHeight: text ? height(text) : 0,
            readOnly: text?.readOnly ?? false,
            holdsReport: text?.value.includes('**GameSlate**') ?? false,
            actions: [...el.querySelectorAll('.qr-actions-row .tool-btn')].map(b => ({
                label: b.textContent?.trim() ?? '',
                height: height(b),
            })),
        };
    });
    expect(
        game,
        s.readOnly && s.holdsReport,
        "the sheet doesn't show the report's text, read-only",
    );
    expect(game, s.textHeight >= MIN_TEXT_PX, `the report's text is ${s.textHeight}px tall`);
    expect(
        game,
        s.actions.some(a => a.label.startsWith('Open on GitHub') || a.label === 'Copy'),
        'no Open or Copy',
    );
    for (const a of s.actions)
        expect(
            game,
            a.height >= MIN_TOUCH_PX,
            `"${a.label}" is ${a.height}px tall, under a touch's ${MIN_TOUCH_PX}`,
        );
    await page.keyboard.press('Escape');
    expect(game, (await sheet.count()) === 0, "Escape doesn't close the report");
    expect(game, posts.length === 0, 'opening and closing the report marked records as sent');
    page.off('request', onRequest);
    if (!wasOpen) await head.click();
}
