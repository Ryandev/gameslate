/*
 * How long the demo's pages may take over a click or a wait that names no time of its own. Not a
 * budget: WebKit runs on the laptop, and on 2026-12-23 a tap that takes 0.3 s alone took 6 s
 * beside other work, and twice ran past Playwright's 30 s and failed a batch of releases. So a wait for
 * something that must come names no time of its own: a shorter one fails on a busy laptop (#914).
 */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** The browser, with that room in every context it makes. */
export function withRoom(browser) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async opts => {
        const ctx = await newContext(opts);
        ctx.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        return ctx;
    };
    return browser;
}
