#!/usr/bin/env node
/*
 * Setup's own pages, pressed as a player without an administrator's rights presses them
 * (docs/specs/windows.md, WINDOWS-33), on a Windows machine GitHub throws away: a plain Install to its
 * last page and Mabel in the browser; Advanced install on a second Setup, where "Keep Mabel up to
 * date" isn't offered; and on a first one, where it is, ticked.
 *   node tools/windows-path-pages.mjs <report folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import * as mabel from './windows-path-mabel.mjs';
import * as player from './windows-path-player.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';

const { MINUTE_MS, say } = steps;
const VERSION = '999.0.1';
const SETUP = 'Mabel-*-Setup*';
const BOX = 'Keep Mabel up to date';
const ICON_BOX = 'Create a desktop icon';
const MOST_PAGES = 6;

const has = (parts, words) => parts.find(part => part.words === words);
const shownIn = parts => [...new Set(parts.map(part => part.words).filter(words => words !== ''))];

/** Waits for a page that says these words, and keeps a picture of it. */
async function pageThatSays(words, { report, name }) {
    let parts = [];
    try {
        await mabel.waitFor(
            `Setup to say "${words}"`,
            () => {
                parts = player.partsOf(SETUP);
                return parts.some(part => part.words.includes(words));
            },
            3 * MINUTE_MS,
        );
    } finally {
        player.pictureOfScreen(path.join(report, `${name}.png`));
        say(`${name}: ${JSON.stringify(shownIn(parts))}`);
    }
    return parts;
}

/** From the first page through Advanced install to the page of boxes, by Next alone. */
async function toTheBoxes(setup, { report, name }) {
    player.startAsPlayer(setup);
    await pageThatSays('Install Mabel', { report, name: `${name}-first` });
    player.pressIn(SETUP, 'Advanced install...');
    for (let pages = 0; pages < MOST_PAGES; pages += 1) {
        const parts = await mabel.waitFor(
            'a page with a button to go on',
            () => {
                const now = player.partsOf(SETUP);
                return (has(now, 'Next') || has(now, ICON_BOX)) && now;
            },
            MINUTE_MS,
        );
        if (has(parts, ICON_BOX)) {
            await pageThatSays(ICON_BOX, { report, name: `${name}-boxes` });
            return parts;
        }
        player.pressIn(SETUP, 'Next');
    }
    throw new Error(`no page offers "${ICON_BOX}"`);
}

async function leaveSetup() {
    player.pressIn(SETUP, 'Cancel');
    await mabel.waitFor(
        'Setup to ask whether to leave',
        () => has(player.partsOf(SETUP), 'Yes'),
        MINUTE_MS,
    );
    player.pressIn(SETUP, 'Yes');
    await mabel.waitFor('Setup to leave', () => !player.isOpen(SETUP), MINUTE_MS);
}

async function plainInstall(setup, report) {
    player.startAsPlayer(setup);
    const first = await pageThatSays('Install Mabel', { report, name: 'plain-first' });
    for (const words of ['Install', 'Advanced install...', 'Cancel'])
        if (!has(first, words)) throw new Error(`the first page has no "${words}"`);
    player.pressIn(SETUP, 'Install');
    const last = await pageThatSays('Mabel is installed', { report, name: 'plain-last' });
    if (!has(last, 'Run Mabel now')) throw new Error('the last page does not offer to run Mabel');
    player.pressIn(SETUP, 'Finish');
    await steps.comesUp();
    say('two presses, Install and Finish, and Mabel answers');
}

/** Whether a browser window came by itself, in that account. */
async function browserOpens(report) {
    let programs = [];
    try {
        await mabel.waitFor(
            'a browser window to open by itself',
            () => {
                programs = player.programsOfPlayer();
                return programs.some(({ name, title }) => name === 'msedge' && title !== '');
            },
            2 * MINUTE_MS,
        );
    } finally {
        player.pictureOfScreen(path.join(report, 'browser.png'));
        say(`that account runs: ${JSON.stringify(programs)}`);
    }
    if (!programs.some(({ name }) => name === 'Mabel'))
        throw new Error('Mabel does not run as that account');
}

async function removeMabel(places) {
    player.startAsPlayer(path.join(places.app, 'unins000.exe'), '/VERYSILENT /SUPPRESSMSGBOXES');
    await mabel.waitFor(
        'Mabel to be uninstalled',
        () => ['app', 'unins000.exe'].every(name => !fs.existsSync(path.join(places.app, name))),
        2 * MINUTE_MS,
    );
}

async function thePages(setup, report) {
    const places = player.placesOfPlayer();
    await plainInstall(setup, report);
    await browserOpens(report);

    const second = await toTheBoxes(setup, { report, name: 'second' });
    if (has(second, BOX)) throw new Error(`a second Setup offers "${BOX}"`);
    say(`a second Setup, Advanced: "${BOX}" is not offered`);
    await leaveSetup();

    await removeMabel(places);
    const fresh = await toTheBoxes(setup, { report, name: 'fresh' });
    const box = has(fresh, BOX);
    if (!box) throw new Error(`a first Setup, Advanced, does not offer "${BOX}"`);
    if (box.ticked === false) throw new Error(`"${BOX}" is offered unticked`);
    say(`a first Setup, Advanced: "${BOX}" is offered, ticked: ${box.ticked ?? 'see the picture'}`);
    await leaveSetup();
}

async function main(report) {
    steps.onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    const here = process.cwd();
    throwaway.stampCheckout(here, throwaway.makeThrowawayKeys(Date.now()), VERSION);
    throwaway.buildMabel(here);
    /* where the other account may read it */
    const setup = path.join(process.env.PUBLIC, `Mabel-${VERSION}-Setup.exe`);
    fs.copyFileSync(throwaway.packageSetup(here, VERSION), setup);
    say(`built today's code as ${VERSION}; an account in the groups: ${player.makePlayer()}`);
    await thePages(setup, report);
    say("done: Setup's pages, pressed without an administrator's rights");
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-pages.mjs <report folder>');
await main(path.resolve(report));
process.exit(0);
