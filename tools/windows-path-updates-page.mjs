/*
 * What Mabel's own pages say of updates on a real Windows (docs/specs/windows.md, WINDOWS-31, 34):
 * Settings → Updates read and pressed in Edge, and the line a plugin's page has for its updates.
 */
import { openSettingsPage } from './ui-check-nav.mjs';
import { PAGE, waitFor } from './windows-path-mabel.mjs';

const OPEN_MS = 60_000;
/* an open page asks Mabel every 30 s, and a Mabel just started looks for updates a minute later */
const SHOWS_MS = 150_000;

/** What a plugin that gets no updates says; the web app's own words, held equal by a test. */
export const NO_UPDATES = 'No updates: added from a zip';

/** A plugin that is another version than it was, by an update, and whose page denies it gets any. */
export function saysNoUpdates({ name, from, to }, words) {
    if (to === from) return [];
    if (!words.includes(to)) return [`${name}'s page doesn't name ${to}, which runs: ${words}`];
    return words.includes(NO_UPDATES)
        ? [`${name} went from ${from} to ${to}, yet says "${NO_UPDATES}"`]
        : [];
}

/** Settings → Updates as it stands, or null while it isn't there. Run in the browser from its source
 * text, so it holds its selectors as literals and nothing from this module. */
export function readUpdatesPage(doc) {
    const section = doc.querySelector('.updates-section');
    const lines = section?.querySelector('.update-lines');
    if (!section || !lines) return null;
    const wordsOf = element => element.textContent.trim();
    const notes = lines.querySelector('.update-notes');
    return {
        on: section.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true',
        sentences: [...lines.querySelectorAll(':scope > p')].map(wordsOf),
        notes: notes && {
            title: wordsOf(notes.querySelector('span')),
            items: [...notes.querySelectorAll('li')].map(wordsOf),
        },
        buttons: [...section.querySelectorAll('button:not([role="switch"])')].map(
            button => `${wordsOf(button)}${button.disabled ? ' (greyed)' : ''}`,
        ),
    };
}

/** How the page differs from what it should show: the switch, the version that runs and the sentence
 * under it, the notes or none, and what can be pressed beside Check now (UPDATES-40 to 44). */
export function updatesPageProblems(seen, { on, installed, says, notes, press }) {
    if (seen === null) return ['Settings → Updates is not on the page'];
    const expected = {
        on,
        sentences: [`Mabel ${installed}`, says],
        notes: notes && { title: `What's new in ${notes.version}`, items: notes.items },
        buttons: [...press, 'Check now'],
    };
    const shown = { ...seen, sentences: seen.sentences.slice(0, 2) };
    return Object.entries(expected)
        .filter(([part, value]) => JSON.stringify(shown[part]) !== JSON.stringify(value))
        .map(
            ([part, value]) =>
                `${part}: should be ${JSON.stringify(value)}, is ${JSON.stringify(shown[part])}`,
        );
}

/** Opens it in a tab of its own. `shows` waits until it is as expected, and returns what it showed. */
export async function openUpdatesPage(browser) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(PAGE, { waitUntil: 'load', timeout: OPEN_MS });
    await openSettingsPage(page, 'updates');
    const section = page.locator('.updates-section');
    const read = async () => {
        try {
            return await page.evaluate(`(${readUpdatesPage.toString()})(document)`);
        } catch {
            /* Recovered: the page is between two documents; asked again within the budget */
            return null;
        }
    };
    return {
        close: () => page.close(),
        press: label => section.getByRole('button', { name: label, exact: true }).click(),
        pressSwitch: () => section.getByRole('switch').click(),
        shows: async (when, expected) => {
            let seen = null;
            try {
                await waitFor(
                    `Settings → Updates, ${when}`,
                    async () => {
                        seen = await read();
                        return updatesPageProblems(seen, expected).length === 0;
                    },
                    SHOWS_MS,
                );
            } catch (error) {
                const problems = updatesPageProblems(seen, expected).join('; ');
                throw new Error(`Settings → Updates, ${when}: ${problems}`, { cause: error });
            }
            return JSON.stringify(seen);
        },
    };
}
