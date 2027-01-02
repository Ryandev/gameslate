/*
 * The body of the no-game page (SHELL-57, 59, 71, 76): "Ready when you are", three questions, at
 * most the Connect card, and, with the setup question open, the steps for the system the PC runs,
 * the two launch lines (Steam's and a terminal's) in the Linux ones only. The Connect card and the lines are marked in the page
 * (data-connect-card, data-launch-line) and counted apart, so a third thing beside them is still
 * found.
 */

/** How long a Windows PC's page is left to settle on its steps (under a second). */
export const SETTLE_MS = 400;

/** The question that holds the steps, as the page words it. */
export const SETUP_QUESTION = 'How do I set up Mabel with my game?';

/**
 * The measure once the page has settled, apart from the browser so a test can drive it with a
 * made-up clock: the questions are waited for, then SETTLE_MS, since the page's own read of
 * /api/network lands a moment after them and decides which steps it starts on. A PC that was not
 * read, or says something unknown, is measured at once (the judge fails it).
 */
export const settledBody = async ({ pcOs, waitFor, sleep, measure }) => {
    if (pcOs === 'windows' || pcOs === 'other') {
        await waitFor('questions');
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
        waitFor: () => until('.fm-main.no-game-steps .no-game-q', 5000),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        measure: async os => {
            /* the setup question is opened if it is not, and left open: a second read must not close it */
            const setup = page.getByRole('button', { name: SETUP_QUESTION });
            if ((await setup.count()) > 0 && (await setup.getAttribute('aria-expanded')) !== 'true')
                await setup.click();
            return page.evaluate(measureIn, os);
        },
    });
};

/* run in the page */
function measureIn(os) {
    const main = document.querySelector('.fm-main.no-game-steps');
    const marked = el =>
        el.hasAttribute('data-connect-card') || el.hasAttribute('data-launch-line');
    return {
        pcOs: os,
        title: main?.querySelector('h2')?.textContent ?? null,
        others: [...(main?.children ?? [])].filter(el => !marked(el)).length || -1,
        connectCards: document.querySelectorAll('.fm-main.no-game-steps > [data-connect-card]')
            .length,
        questions: document.querySelectorAll('.fm-main.no-game-steps .no-game-q').length,
        open: document.querySelectorAll(
            '.fm-main.no-game-steps .no-game-q-button[aria-expanded="true"]',
        ).length,
        pressed:
            document
                .querySelector('.fm-main.no-game-steps .choice-rows-switch input:checked')
                ?.closest('label')?.textContent ?? null,
        launchLines: document.querySelectorAll('.fm-main.no-game-steps [data-launch-line]').length,
    };
}

/** Why the body is wrong (or null): the no-game page, at most one Connect card, the steps for the PC's system. */
export const bodyProblem = m => {
    if (m.pcOs === null) {
        return "this check's own read of /api/network failed, so the steps cannot be judged (SHELL-59); the page itself is not found wrong";
    }
    /* the page's own enum (usePcOs.ts) holds these two and no other */
    if (m.pcOs !== 'windows' && m.pcOs !== 'other') {
        return `/api/network says pcOs ${JSON.stringify(m.pcOs ?? null)}, which is neither "windows" nor "other", so the steps cannot be judged (SHELL-59)`;
    }
    if (m.title !== 'Ready when you are' || m.others !== 2 || m.questions !== 3) {
        return `the body holds "${m.title}", ${m.others} elements and ${m.questions} questions, not "Ready when you are" and the three questions (SHELL-57)`;
    }
    if (m.connectCards > 1) {
        return `the body holds ${m.connectCards} Connect cards, not at most one (SHELL-57)`;
    }
    if (m.open !== 1) {
        return `${m.open} questions are open with the setup question asked for, not one at a time (SHELL-57)`;
    }
    const want = m.pcOs === 'windows' ? 'Windows' : 'Linux';
    if (m.pressed !== want) {
        return `the steps shown start on "${m.pressed}" where the PC says ${m.pcOs}, not "${want}" (SHELL-59, SHELL-76)`;
    }
    const lines = m.pcOs === 'windows' ? 0 : 2;
    if (m.launchLines !== lines) {
        return `the body holds ${m.launchLines} launch lines where the PC says ${m.pcOs}, not ${lines} (SHELL-71, SHELL-84)`;
    }
    return null;
};
