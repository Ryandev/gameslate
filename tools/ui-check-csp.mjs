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
