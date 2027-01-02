/*
 * What Mabel's own pages say of updates on a real Windows (docs/specs/windows.md, WINDOWS-31, 34):
 * Settings → Updates read and pressed in Edge, and the line a plugin's page has for its updates.
 */
import { performance } from 'node:perf_hooks';
import { openSettingsPage } from './ui-check-nav.mjs';
import { askIfThere, PAGE, waitFor } from './windows-path-ask.mjs';

const OPEN_MS = 60_000;
/* an open page asks Mabel every 30 s, and a Mabel just started looks for updates a minute later */
const SHOWS_MS = 150_000;
/* the page says nothing of its plugins until their list has come (UPDATES-48) */
const PLUGINS_COME_MS = 10_000;
/** An open page reads the plugins' list again 5 s after its last answer. While a check goes on that list
 * changes between two reads, so a line that differs is wrong only once the list has stood this long:
 * one such wait, with room for slow answers. */
export const PLUGINS_WRONG_MS = 15_000;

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

/** What's new while it is shut, as it is at first (UPDATES-42): pressed before its lines are read. */
export const SHUT_NOTES = '.update-notes button[aria-expanded="false"]';
const PRESS_MS = 2000;

/** Settings → Updates as it stands, or null while it isn't there. Run in the browser from its source
 * text, so it holds its selectors as literals and nothing from this module. */
export function readUpdatesPage(doc) {
    const section = doc.querySelector('.updates-section');
    const lines = section?.querySelector('.update-lines');
    if (!section || !lines) return null;
    const wordsOf = element => element.textContent.trim();
    const notes = lines.querySelector('.update-notes');
    const toggle = section.querySelector('[role="switch"]');
    const parts = [...lines.children];
    const heading = parts.findIndex(part => part.matches('h3'));
    const rows = parts.findIndex(part => part.matches('.update-plugin-rows'));
    const sentencesOf = some => some.filter(part => part.matches('p')).map(wordsOf);
    return {
        on: toggle && toggle.getAttribute('aria-checked') === 'true',
        mabel: sentencesOf(heading < 0 ? parts : parts.slice(0, heading)),
        plugins: heading < 0 ? null : sentencesOf(parts.slice(heading, rows)),
        warnings: [...section.querySelectorAll('.update-warning')].map(wordsOf),
        notes: notes && {
            title: wordsOf(notes.querySelector('button')),
            items: [...notes.querySelectorAll('.unpaired-answer :is(p, h4, li)')].map(wordsOf),
        },
        buttons: [...section.querySelectorAll('button:not([role="switch"])')]
            .filter(button => !button.closest('.update-notes'))
            .map(button => `${wordsOf(button)}${button.disabled ? ' (greyed)' : ''}`),
    };
}

/** What the plugins' line should say of the plugins as `/api/plugins` lists them, once they have been
 * checked: before that the page has no such line (UPDATES-45). */
export function pluginsSentences(plugins, on) {
    const installed = plugins.map(plugin => plugin.installed).filter(Boolean);
    const asks = installed.filter(({ update, index }) =>
        [update, index?.blocked === null ? index : null].some(each => each?.wants.length > 0),
    ).length;
    const quiet = installed.map(({ update }) => update).filter(each => each?.wants.length === 0);
    const tomorrow = quiet.filter(({ automatic }) => automatic && on).length;
    const open = quiet.length - tomorrow;
    const lines = [
        [asks, 'update needs your yes.', 'updates need your yes.'],
        [tomorrow, 'update installs tomorrow.', 'updates install tomorrow.'],
        [open, 'update is available.', 'updates are available.'],
    ]
        .filter(([count]) => count > 0)
        .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
    return lines.length > 0 ? lines : ['All up to date.'];
}

/** How the page differs from what it should show: the switch, the version that runs and the sentence or
 * sentences under it, the plugins' line, any warning, the notes or none, and the buttons beside Check now
 * (UPDATES-40 to 45). */
export function updatesPageProblems(seen, expected) {
    if (seen === null) return ['Settings → Updates is not on the page'];
    const { on, installed, says, plugins, warnings = [], notes, press } = expected;
    const wanted = {
        on,
        mabel: [`Mabel ${installed}`, ...[says].flat()],
        plugins,
        warnings,
        notes: notes && { title: `What's new in ${notes.version}`, items: notes.items },
        buttons: [...press, 'Check now'],
    };
    return Object.entries(wanted)
        .filter(([part, value]) => JSON.stringify(seen[part]) !== JSON.stringify(value))
        .map(
            ([part, value]) =>
                `${part}: should be ${JSON.stringify(value)}, is ${JSON.stringify(seen[part])}`,
        );
}

/** The page while a game is read and a newer version is ready (UPDATES-41). */
export const waitsForGame = ({ installed, version }) => ({
    on: true,
    installed,
    says: `Mabel ${version} installs once you stop playing.`,
    notes: null,
    press: [],
});

/** The page after an install Windows refused (UPDATES-43). */
export function didNotInstall({ installed, version }) {
    const said = `Mabel ${version} didn't install. You still have ${installed}.`;
    return {
        on: true,
        installed,
        says: [said, "Close any window open in Mabel's folder, then try again."],
        warnings: [said],
        notes: null,
        press: ['Try again'],
    };
}

const isOfPlugins = problem => problem.startsWith('plugins: ');

/** One look after another at the page, and at the PC's plugins after it, until the page is as expected.
 * Each says what was seen, how that differs, and why waiting longer is no use (`fails`), if it is so. */
export function updatesPageLooks({ read, listPlugins, now = () => performance.now() }, expected) {
    let othersRightAt = null;
    /* what the line should say, and since when the PC's list has said so, look after look */
    let stands = { line: null, since: 0 };
    const whyNot = (seen, problems) => {
        if (problems.length === 0 || !problems.every(isOfPlugins)) return null;
        othersRightAt ??= now();
        if (seen.plugins === null)
            return now() - othersRightAt > PLUGINS_COME_MS
                ? 'the line of the plugins never came'
                : null;
        return now() - Math.max(othersRightAt, stands.since) > PLUGINS_WRONG_MS
            ? 'the line of the plugins stays wrong'
            : null;
    };
    return async () => {
        const seen = await read();
        const list = await listPlugins();
        if (!list) {
            /* Mabel is stopped or starting: nothing to hold the page against, and it reads afresh after */
            stands = { line: null, since: now() };
            return { seen, problems: ["the PC's plugins couldn't be read"], fails: null };
        }
        const plugins = pluginsSentences(list.plugins, expected.on);
        const line = plugins.join(' ');
        if (line !== stands.line) stands = { line, since: now() };
        const problems = updatesPageProblems(seen, { ...expected, plugins });
        return { seen, problems, fails: whyNot(seen, problems) };
    };
}

/** Opens it in a tab of its own: of the browser, a new device's, or of a profile, beside its others.
 * `shows` waits until it is as expected, its plugins' line as the PC lists them, and returns what it
 * showed. */
export async function openUpdatesPage(browser) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(PAGE, { waitUntil: 'load', timeout: OPEN_MS });
    await openSettingsPage(page, 'updates');
    const section = page.locator('.updates-section');
    const read = async () => {
        try {
            const shut = page.locator(SHUT_NOTES);
            if ((await shut.count()) > 0) await shut.click({ timeout: PRESS_MS });
            return await page.evaluate(`(${readUpdatesPage.toString()})(document)`);
        } catch {
            /* Recovered: the page is between two documents; asked again within the budget */
            return null;
        }
    };
    return {
        close: () => page.close(),
        shot: file => page.screenshot({ path: file }),
        press: label => section.getByRole('button', { name: label, exact: true }).click(),
        pressSwitch: () => section.getByRole('switch').click(),
        shows: async (when, expected) => {
            const listPlugins = () => askIfThere('/api/plugins');
            const look = updatesPageLooks({ read, listPlugins }, expected);
            let last = { seen: null, problems: [], fails: null };
            const isRight = async () => {
                last = await look();
                if (last.fails) throw new Error(last.fails);
                return last.problems.length === 0;
            };
            try {
                await waitFor(`Settings → Updates, ${when}`, isRight, SHOWS_MS);
            } catch (error) {
                const told = `${error.message}: ${last.problems.join('; ')}`;
                throw new Error(`Settings → Updates, ${when}: ${told}`, { cause: error });
            }
            return JSON.stringify(last.seen);
        },
    };
}
