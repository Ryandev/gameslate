/*
 * What the page says on a real Windows while no game runs (docs/specs/windows.md, WINDOWS-35; SHELL-57
 * to 59, 76, 78): its three questions, opened one after another in Edge.
 */
import { bodyProblem, readBody, SETUP_QUESTION } from './ui-check-no-game-body.mjs';
import { PAGE } from './windows-path-mabel.mjs';

const OPEN_MS = 60_000;

/** Each question, and the words and buttons its answer must hold on a Windows PC. The app's own
 * words, held equal by a test. */
export const ANSWERS = [
    { question: 'Is my game supported?', holds: ['New games are always being added.'] },
    {
        question: SETUP_QUESTION,
        holds: ['Show Windows Steps', 'Show Linux Steps', 'Nothing to set up', 'press Allow.'],
    },
    { question: 'Still stuck?', holds: ['Ask on Discord', 'Report a problem'] },
];

/** What an answer should hold and doesn't. */
export const missingFromAnswer = ({ holds }, words) =>
    holds.filter(text => !words.replace(/\s+/g, ' ').includes(text));

/** Opens the page in a tab of its own, reads it whole, and returns what its answers said. */
export async function readNoGamePage(browser) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(PAGE, { waitUntil: 'load', timeout: OPEN_MS });
    const problem = bodyProblem(await readBody(page));
    if (problem) throw new Error(problem);
    const told = [];
    for (const answer of ANSWERS) {
        const button = page.getByRole('button', { name: answer.question });
        if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
        const words = await page.locator('.no-game-q-body').innerText();
        const missing = missingFromAnswer(answer, words);
        if (missing.length > 0)
            throw new Error(`"${answer.question}" doesn't say ${missing.join(', ')}: ${words}`);
        told.push(`${answer.question} ${words.replace(/\s*\n\s*/g, ' | ')}`);
    }
    await page.close();
    return told;
}
