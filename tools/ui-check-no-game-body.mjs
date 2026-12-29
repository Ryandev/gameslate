/*
 * The body of the no-game page (SHELL-57, SHELL-71): the next steps, at most the Connect card, and
 * the Steam launch line exactly where the PC says its system is not Windows. The Connect card and
 * the line are marked in the page (data-connect-card, data-launch-line) and counted apart, so a
 * third thing beside them is still found.
 */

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
    /* the line appears when the PC's answer reaches the page, a moment after the steps */
    if (pcOs === 'other') {
        await page
            .waitForFunction(
                () => document.querySelector('.fm-main.no-game-steps > [data-launch-line]'),
                undefined,
                { timeout: 5000 },
            )
            .catch(() => undefined); /* Recovered: the judge reports a missing line */
    }
    return page.evaluate(os => {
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
    }, pcOs);
};

/** Why the body is wrong (or null): the no-game steps, at most one Connect card, the line where due. */
export const bodyProblem = m => {
    if (m.pcOs === null) {
        return 'the PC did not say its system (/api/network), so the launch line cannot be judged (SHELL-71)';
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
