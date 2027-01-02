#!/usr/bin/env node
/*
 * What Setup does about updates (docs/specs/windows.md, WINDOWS-32; INSTALLER-09, 15), on a Windows
 * machine GitHub throws away: today's code as a throwaway Setup, installed plainly, run a second time
 * over a saved switch, installed with "Keep Mabel up to date" unticked, and installed over a published
 * 2.6.0 nobody changed anything in.
 *   node tools/windows-path-choices.mjs <report folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import * as mabel from './windows-path-mabel.mjs';
import { downloadSetup } from './windows-path-releases.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';
import { openUpdatesPage } from './windows-path-updates-page.mjs';

const { MINUTE_MS, say } = steps;
const VERSION = '999.0.1';
const BEFORE = '2.6.0';
const TASK = 'keepupdated';
const UNTICKED = `/MERGETASKS=!${TASK}`;

const startsOff = places => path.join(places.app, 'updates-start-off');
const savedSwitch = places => path.join(places.app, 'update', 'state.json');

function expectStartsOff(places, expected, when) {
    const there = fs.existsSync(startsOff(places));
    if (there !== expected)
        throw new Error(`${when}: updates-start-off is ${there ? '' : 'not '}there`);
    if (there && fs.statSync(startsOff(places)).size > 0)
        throw new Error(`${when}: it isn't empty`);
    say(`${when}: updates-start-off is ${there ? 'there, and empty' : 'not there'}`);
}

function expectTicked(expected, when) {
    const ticked = mabel.tickedInSetup();
    if (ticked.includes(TASK) !== expected)
        throw new Error(`${when}: the boxes ticked were ${ticked.join(', ') || 'none'}`);
    say(`${when}: the boxes ticked were ${ticked.join(', ') || 'none'}`);
}

async function start(places) {
    mabel.startAsFinishDoes(places);
    await steps.comesUp();
}

async function quit(places) {
    say(mabel.throughTray(places, ['menu', 'quit']));
    await mabel.waitFor(
        'Mabel to leave',
        () => mabel.processesOf(places.app).length === 0,
        MINUTE_MS,
    );
}

/** Saves the switch, quits, runs Setup over it, and starts again: it must be as it was. */
async function secondSetupKeeps(places, setup, { on, extra, startsOff: fileThere = false }) {
    const when = `a second Setup${extra.length > 0 ? ` with ${extra.join(' ')}` : ''}, updates ${on ? 'on' : 'off'}`;
    await mabel.askMabel('/api/updates/switch', { on });
    await quit(places);
    const saved = fs.readFileSync(savedSwitch(places), 'utf8');
    mabel.installMabel(setup, extra);
    if (
        !fs.existsSync(savedSwitch(places)) ||
        fs.readFileSync(savedSwitch(places), 'utf8') !== saved
    )
        throw new Error(`${when}: update\\state.json was removed or changed`);
    expectStartsOff(places, fileThere, when);
    say(`${when}: the switch's record is byte for byte as it was`);
    await start(places);
    await expectUpdates(on, when);
}

/** Settings → Updates as the page is told it, Mabel's own and the plugins', with nothing pressed. */
async function updatesNow() {
    const { on, plugins } = await mabel.askMabel('/api/updates');
    return { both: on === plugins.on ? on : null, told: `Mabel ${on}, its plugins ${plugins.on}` };
}

async function expectUpdates(on, when) {
    const { both, told } = await updatesNow();
    const word = on ? 'on' : 'off';
    if (both !== on)
        throw new Error(`${when}: updates should be ${word} for both, but are: ${told}`);
    say(`${when}: updates are ${word} for both`);
}

async function restarted(places) {
    await quit(places);
    await start(places);
}

/** Uninstalls, and takes what a silent uninstall keeps for the player too: the next is a first install. */
async function asIfNeverInstalled(places) {
    await quit(places);
    await steps.removed(places);
    expectStartsOff(places, false, 'after the uninstall');
    for (const folder of [places.config, places.data, places.app])
        fs.rmSync(folder, { recursive: true, force: true });
}

async function plainInstall(places, setup) {
    mabel.installMabel(setup);
    expectTicked(true, 'a plain first install');
    expectStartsOff(places, false, 'a plain first install');
    await start(places);
    await expectUpdates(true, 'a plain first install, nothing pressed');
    await steps.pluginsArrive();
    await restarted(places);
    await expectUpdates(true, 'a plain first install, started again');
    await secondSetupKeeps(places, setup, { on: true, extra: [] });
    await secondSetupKeeps(places, setup, { on: false, extra: [] });
    await secondSetupKeeps(places, setup, { on: false, extra: [UNTICKED] });
    await secondSetupKeeps(places, setup, { on: true, extra: [UNTICKED] });
}

/** Updates were on, and its silent uninstall keeps the plugins' answer: the box, unticked since, is the
 * last thing that person said (the lead, 2027-01-01). */
async function untickedAfterOn(places, setup) {
    await quit(places);
    await steps.removed(places);
    const kept = JSON.parse(fs.readFileSync(path.join(places.config, 'config.json'), 'utf8'));
    if (kept.checkForPluginUpdates !== true)
        throw new Error(
            `no older yes is left for the box to win over: ${kept.checkForPluginUpdates}`,
        );
    say("after the uninstall: the plugins' older yes is still saved");
    mabel.installMabel(setup, [UNTICKED]);
    expectStartsOff(places, true, 'installed again, unticked, after updates were on');
    await start(places);
    await expectUpdates(false, 'installed again, unticked, after updates were on');
    await restarted(places);
    await expectUpdates(false, 'the same, started again');
    await asIfNeverInstalled(places);
}

async function untickedInstall(places, setup) {
    mabel.installMabel(setup, [UNTICKED]);
    expectTicked(false, 'a first install, unticked');
    expectStartsOff(places, true, 'a first install, unticked');
    mabel.installMabel(setup);
    expectStartsOff(places, true, 'a plain second Setup after it');
    await start(places);
    await expectUpdates(false, 'an unticked first install, nothing pressed');
    await steps.pluginsArrive();
    await restarted(places);
    await expectUpdates(false, 'an unticked first install, started again');
    await quit(places);
    mabel.installMabel(setup, [UNTICKED]);
    expectStartsOff(places, true, 'installed over it, unticked again');
    await start(places);
    await expectUpdates(false, 'installed over it, unticked again');
    await mabel.askMabel('/api/updates/switch', { on: true });
    await restarted(places);
    expectStartsOff(places, true, 'switched on and started again');
    await expectUpdates(true, 'switched on after an unticked install, started again');
    /* on Windows a saved answer wins over the file, a newer Setup's too (UPDATES-08, INSTALLER-15) */
    await secondSetupKeeps(places, setup, { on: true, extra: [UNTICKED], startsOff: true });
    await asIfNeverInstalled(places);
}

/** WINDOWS-32: 2.6.0 was born with updates off and saved that, pressed or not: it reads as the
 * person's own no, and stays until they switch it on, once, for Mabel and its plugins. */
async function overUntouched(places, setup, report) {
    mabel.installMabel(await downloadSetup(BEFORE, report));
    await start(places);
    await steps.pluginsArrive();
    const { installed, on } = await mabel.askMabel('/api/updates');
    if (installed !== BEFORE || on)
        throw new Error(`an untouched ${BEFORE}: runs ${installed}, updates ${on}`);
    say(`${BEFORE}, as published, nothing pressed: updates are off`);
    await quit(places);
    mabel.installMabel(setup);
    await start(places);
    await expectUpdates(false, `today's Setup over an untouched ${BEFORE}`);
    await restarted(places);
    await expectUpdates(false, 'the same, started again');
    const browser = await chromium.launch({ channel: 'msedge' });
    const page = await openUpdatesPage(browser);
    await page.pressSwitch();
    await mabel.waitFor(
        'the switch pressed on the page to be saved',
        async () => (await updatesNow()).both === true,
        MINUTE_MS,
    );
    await browser.close();
    await restarted(places);
    await expectUpdates(true, 'the switch pressed once in Settings → Updates, started again');
    await asIfNeverInstalled(places);
}

async function main(report) {
    const places = steps.onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    const here = process.cwd();
    throwaway.stampCheckout(here, throwaway.makeThrowawayKeys(Date.now()), VERSION);
    throwaway.buildMabel(here);
    const setup = throwaway.packageSetup(here, VERSION);
    say(`built today's code as ${VERSION}`);
    await plainInstall(places, setup);
    await untickedAfterOn(places, setup);
    await untickedInstall(places, setup);
    await overUntouched(places, setup, report);
    say('done: updates start as the box said, and a saved answer wins over it');
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-choices.mjs <report folder>');
await main(path.resolve(report));
process.exit(0);
