/*
 * CSP-02: the page's own Content-Security-Policy (with require-trusted-types-for) is enforced in
 * the demo run, so a script error, or a `securitypolicyviolation` event from the app or a library
 * it ships, goes into the run's page errors and fails it.
 */

/* before the page loads: every uncaught script error and every violation the document reports */
export async function collectPageErrors(page, errors) {
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('reportCspViolation', msg => errors.push(`CSP violation: ${msg}`));
    await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', e => {
            window.reportCspViolation(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`);
        });
    });
}

/*
 * CSP-02, CSP-03: the demo game's map (open on the Map tab) drew its floor plan from the SVG as vector shapes. The map
 * falls back to the plain image when the SVG can't be parsed, which hides a parser the page's
 * Trusted Types policy refuses (Chromium: "This document requires 'TrustedHTML'"), so an image
 * alone isn't a pass here.
 */
export async function checkVectorFloorplanDrawn(page, report) {
    const shapes = await page
        .waitForFunction(
            () => {
                const n = document.querySelectorAll('.map-viewport .map-vector-svg > *').length;
                return n > 0 ? n : false;
            },
            null,
            { timeout: 5000 },
        )
        .then(h => h.jsonValue())
        .catch(() => 0);
    report(shapes > 0, 'the map drew no vector floor plan from its SVG (parser refused?)');
}
