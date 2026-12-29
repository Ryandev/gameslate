/*
 * The body of the no-game page (SHELL-57, SHELL-71): the next steps, at most the Connect card, and
 * the Steam launch line exactly where the PC says its system is not Windows. The Connect card and
 * the line are marked in the page (data-connect-card, data-launch-line) and counted apart, so a
 * third thing beside them is still found.
 */

/** How long a Windows PC's page is left to draw a line it should not have (under a second). */
export const SETTLE_MS = 400;

/**
 * The measure once the page has settled, apart from the browser so a test can drive it with a
 * made-up clock: where the PC says `other` it waits for the line itself; where it says `windows`
 * it waits for the steps, then SETTLE_MS, since the page's own read of /api/network lands a moment
 * after them and a stray line would be drawn only then. Anything else is measured at once (the
 * judge fails it).
 */
export const settledBody = async ({ pcOs, waitFor, sleep, measure }) => {
    if (pcOs === 'other') await waitFor('line');
    else if (pcOs === 'windows') {
        await waitFor('steps');
        await sleep(SETTLE_MS);
    }
    return measure(pcOs);
};

/** What the page's body holds, read in the page. `pcOs` is what /api/network says (null if unread). */
export const readBody = async page => {
    const pcOs = await page.evaluate(async () => {
        try {
            const json = await (await fetch('/api/network', { cache: 'no-store' })).json();
            return typeof json?.pcOs === 'string' ? json.pcOs : null;
        } catch {
            return null;
        }
    });
    const until = (selector, timeout) =>
        page
            .waitForFunction(sel => document.querySelector(sel), selector, { timeout })
            .catch(() => undefined); /* Recovered: the judge reports what is missing */
    return settledBody({
        pcOs,
        waitFor: what =>
            what === 'line'
                ? until('.fm-main.no-game-steps > [data-launch-line]', 5000)
                : until('.fm-main.no-game-steps ol li', 5000),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        measure: os => page.evaluate(measureIn, os),
    });
};

/* run in the page */
function measureIn(os) {
    const main = document.querySelector('.fm-main.no-game-steps');
    const marked = el =>
        el.hasAttribute('data-connect-card') || el.hasAttribute('data-launch-line');
    return {
        pcOs: os,
        others: [...(main?.children ?? [])].filter(el => !marked(el)).length || -1,
        connectCards: document.querySelectorAll('.fm-main.no-game-steps > [data-connect-card]')
            .length,
        launchLines: document.querySelectorAll('.fm-main.no-game-steps > [data-launch-line]')
            .length,
        steps: document.querySelectorAll('.fm-main.no-game-steps ol li').length,
    };
}

/** Why the body is wrong (or null): the no-game steps, at most one Connect card, the line where due. */
export const bodyProblem = m => {
    if (m.pcOs === null) {
        return "this check's own read of /api/network failed, so the launch line cannot be judged (SHELL-71); the page itself is not found wrong";
    }
    /* the page's own enum (usePcOs.ts) holds these two and no other */
    if (m.pcOs !== 'windows' && m.pcOs !== 'other') {
        return `/api/network says pcOs ${JSON.stringify(m.pcOs ?? null)}, which is neither "windows" nor "other", so the launch line cannot be judged (SHELL-71)`;
    }
    if (m.others !== 2 || m.steps !== 3 || m.connectCards > 1) {
        return `the body holds ${m.others} elements (and ${m.connectCards} Connect cards) and ${m.steps} steps, not the no-game steps and at most the Connect card (SHELL-57)`;
    }
    const want = m.pcOs === 'other' ? 1 : 0;
    if (m.launchLines !== want) {
        return `the body holds ${m.launchLines} launch lines where the PC says ${m.pcOs}, not ${want} (SHELL-71)`;
    }
    return null;
};
