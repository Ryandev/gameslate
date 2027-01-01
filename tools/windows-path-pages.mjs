#!/usr/bin/env node
/*
 * Setup's own pages, pressed as a player without an administrator's rights presses them
 * (docs/specs/windows.md, WINDOWS-33), on a Windows machine GitHub throws away: a plain Install to its
 * last page and Mabel running, pressed by a mouse and as a screen reader presses, over a running Mabel too; Advanced install on a second Setup, where "Keep Mabel up to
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
const FOLDER_PAGE = 'Select Destination Location';
const BOXES_PAGE = 'Select Additional Tasks';
const SEEMS_RUNNING = 'Mabel seems to be running';
const ICON_BOX = 'Create a desktop icon';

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

/** The logs an uninstall keeps leave the folder there, and Setup asks whether it may be used. */
async function goOnToAFolderThatIsThere() {
    const shown = await mabel.waitFor(
        'the page after the folder',
        () =>
            player
                .partsOf(SETUP)
                .find(({ words }) => ['Folder Exists', BOXES_PAGE].includes(words)),
        MINUTE_MS,
    );
    if (shown.words !== BOXES_PAGE) player.pressIn(SETUP, 'Yes');
}

/** From the first page through Advanced install to the page of boxes, by Next alone: its boxes. */
async function toTheBoxes(setup, { report, name }) {
    player.startAsPlayer(setup);
    await pageThatSays('Install Mabel', { report, name: `${name}-first` });
    player.pressIn(SETUP, 'Advanced install...');
    /* Setup asks for the folder only where no Mabel is installed yet */
    const next = await mabel.waitFor(
        "Advanced install's first page",
        () => player.partsOf(SETUP).find(({ words }) => [FOLDER_PAGE, BOXES_PAGE].includes(words)),
        MINUTE_MS,
    );
    if (next.words === FOLDER_PAGE) {
        player.pressIn(SETUP, 'Next');
        await goOnToAFolderThatIsThere();
    }
    await pageThatSays(BOXES_PAGE, { report, name: `${name}-boxes` });
    const boxes = player.boxesOf(SETUP);
    say(`${name}: the boxes are ${JSON.stringify(boxes)}`);
    if (!has(boxes, ICON_BOX)) throw new Error(`the boxes were not read: no "${ICON_BOX}"`);
    return boxes;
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

const mabelsOwn = places =>
    mabel.processesOf(places.app).filter(line => line.toLowerCase().endsWith('\\app\\mabel.exe'));

/** Install, then Finish, each pressed as `press` says; over a running Mabel, it is another one after. */
async function plainInstall(setup, { places, report, name, press }) {
    const before = mabelsOwn(places);
    player.startAsPlayer(setup);
    const first = await pageThatSays('Install Mabel', { report, name: `${name}-first` });
    for (const words of ['Install', 'Advanced install...', 'Cancel'])
        if (!has(first, words)) throw new Error(`the first page has no "${words}"`);
    player.pressIn(SETUP, 'Install', press);
    const last = await pageThatSays('Mabel is installed', { report, name: `${name}-last` });
    if (!has(last, 'Run Mabel now')) throw new Error('the last page does not offer to run Mabel');
    const kept = mabelsOwn(places).filter(line => before.includes(line));
    if (kept.length > 0) throw new Error(`Setup left the old Mabel running: ${kept.join('; ')}`);
    player.pressIn(SETUP, 'Finish', press);
    await mabel.waitFor('Setup to close', () => !player.isOpen(SETUP), MINUTE_MS);
    await steps.comesUp();
    if (!player.programsOfPlayer().includes('Mabel'))
        throw new Error('Mabel does not run as that account');
    const over = before.length > 0 ? 'over a running Mabel, which it closed' : 'a first install';
    say(`${name}: Install and Finish pressed by ${press}, ${over}; Mabel answers, as that account`);
    return before.length > 0;
}

/** INSTALLER-16: Setup over a running Mabel where Windows can't be asked which programs run. */
async function cannotBeAsked(setup, report) {
    player.answerQuestions(false);
    try {
        player.startAsPlayer(setup);
        await pageThatSays('Install Mabel', { report, name: 'unasked-first' });
        player.pressIn(SETUP, 'Install');
        await pageThatSays(SEEMS_RUNNING, { report, name: 'unasked-told' });
        if (!player.programsOfPlayer().includes('Mabel'))
            throw new Error('Mabel was not running any more, so Setup said so wrongly');
        player.endMabel();
        player.pressIn(SETUP, 'Back');
        await pageThatSays('Install Mabel', { report, name: 'unasked-back' });
        player.pressIn(SETUP, 'Install');
        await pageThatSays('Mabel is installed', { report, name: 'unasked-last' });
        player.pressIn(SETUP, 'Finish');
        await steps.comesUp();
    } finally {
        player.answerQuestions(true);
    }
    say("with Windows' answer refused: Setup said so, and installed once Mabel was closed");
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
    await plainInstall(setup, { places, report, name: 'reader', press: 'reader' });
    for (const press of ['reader', 'mouse'])
        if (!(await plainInstall(setup, { places, report, name: `${press}-over`, press })))
            throw new Error('no Mabel was running to install over');

    await cannotBeAsked(setup, report);

    const second = await toTheBoxes(setup, { report, name: 'second' });
    if (has(second, BOX)) throw new Error(`a second Setup offers "${BOX}"`);
    say(`a second Setup, Advanced: "${BOX}" is not offered`);
    await leaveSetup();

    await removeMabel(places);
    const fresh = await toTheBoxes(setup, { report, name: 'fresh' });
    const box = has(fresh, BOX);
    if (!box) throw new Error(`a first Setup, Advanced, does not offer "${BOX}"`);
    if (!box.ticked) throw new Error(`"${BOX}" is offered unticked`);
    say(`a first Setup, Advanced: "${BOX}" is offered, ticked`);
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
