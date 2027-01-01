#!/usr/bin/env node
/*
 * What Setup does about updates (docs/specs/windows.md, WINDOWS-32; INSTALLER-09, 15), on a Windows
 * machine GitHub throws away: today's code as a throwaway Setup, installed plainly, run a second time
 * over a saved switch, and installed with "Keep Mabel up to date" unticked.
 *   node tools/windows-path-choices.mjs <report folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import * as mabel from './windows-path-mabel.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';

const { MINUTE_MS, say } = steps;
const VERSION = '999.0.1';
const TASK = 'keepupdated';
const UNTICKED = `/MERGETASKS=!${TASK}`;

/* Mabel's own updater doesn't look for updates-start-off yet, and the plugins follow it (the lead,
 * 2027-01-01, #1316). While this is `false`, updates that are on after an unticked install are expected
 * and reported; set it `true` in the change that brings the fix, and the same thing fails the run. */
const START_OFF_IS_OBEYED = false;

const warn = line => console.log(`::warning title=Windows path::${line}`);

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
async function secondSetupKeeps(places, setup, { on, extra }) {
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
    expectStartsOff(places, false, when);
    await start(places);
    const now = await mabel.askMabel('/api/updates');
    if (now.on !== on) throw new Error(`${when}: the switch is now ${now.on ? 'on' : 'off'}`);
    say(`${when}: the switch is still ${on ? 'on' : 'off'}, its record byte for byte as it was`);
}

/** Settings → Updates as the page is told it, Mabel's own and the plugins', with nothing pressed. */
async function updatesNow() {
    const { on, plugins } = await mabel.askMabel('/api/updates');
    return { both: on === plugins.on ? on : null, told: `Mabel ${on}, its plugins ${plugins.on}` };
}

async function expectOn(when) {
    const { both, told } = await updatesNow();
    if (both !== true) throw new Error(`${when}: updates should be on for both, but are: ${told}`);
    say(`${when}: updates are on for both`);
}

async function expectOff(when) {
    const { both, told } = await updatesNow();
    if (both === false) {
        say(`${when}: updates are off for both`);
        if (!START_OFF_IS_OBEYED) warn(`${when}: off, so set START_OFF_IS_OBEYED to true`);
        return;
    }
    const problem = `${when}: updates should be off for both, but are on: ${told}`;
    if (START_OFF_IS_OBEYED) throw new Error(problem);
    warn(`KNOWN, #1316, ${problem}`);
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
    await expectOn('a plain first install, nothing pressed');
    await steps.pluginsArrive();
    await restarted(places);
    await expectOn('a plain first install, started again');
    await secondSetupKeeps(places, setup, { on: true, extra: [] });
    await secondSetupKeeps(places, setup, { on: false, extra: [] });
    await secondSetupKeeps(places, setup, { on: true, extra: [UNTICKED] });
}

/** Updates were on, and its silent uninstall keeps the plugins' answer: the box, unticked since, is the
 * last thing that person said (the lead, 2027-01-01). */
async function untickedAfterOn(places, setup) {
    await quit(places);
    await steps.removed(places);
    mabel.installMabel(setup, [UNTICKED]);
    expectStartsOff(places, true, 'installed again, unticked, after updates were on');
    await start(places);
    await expectOff('installed again, unticked, after updates were on');
    await asIfNeverInstalled(places);
}

async function untickedInstall(places, setup) {
    mabel.installMabel(setup, [UNTICKED]);
    expectTicked(false, 'a first install, unticked');
    expectStartsOff(places, true, 'a first install, unticked');
    mabel.installMabel(setup);
    expectStartsOff(places, true, 'a plain second Setup after it');
    await start(places);
    await expectOff('an unticked first install, nothing pressed');
    await steps.pluginsArrive();
    await restarted(places);
    await expectOff('an unticked first install, started again');
    await mabel.askMabel('/api/updates/switch', { on: true });
    await restarted(places);
    expectStartsOff(places, true, 'switched on and started again');
    await expectOn('switched on after an unticked install, started again');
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
    say(
        START_OFF_IS_OBEYED
            ? 'done: updates start as the box said, and a saved answer wins over it'
            : 'done: Setup does as the box said; Mabel does not yet (the warnings)',
    );
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-choices.mjs <report folder>');
await main(path.resolve(report));
process.exit(0);
