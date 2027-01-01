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

async function plainInstall(places, setup) {
    mabel.installMabel(setup);
    expectTicked(true, 'a plain first install');
    expectStartsOff(places, false, 'a plain first install');
    await start(places);
    await steps.pluginsArrive();
    say(
        `a plain first install: updates are ${(await mabel.askMabel('/api/updates')).on ? 'on' : 'off'}`,
    );
    await secondSetupKeeps(places, setup, { on: true, extra: [] });
    await secondSetupKeeps(places, setup, { on: false, extra: [] });
    await secondSetupKeeps(places, setup, { on: true, extra: [UNTICKED] });
    await quit(places);
    await steps.removed(places);
}

async function untickedInstall(places, setup) {
    mabel.installMabel(setup, [UNTICKED]);
    expectTicked(false, 'a first install, unticked');
    expectStartsOff(places, true, 'a first install, unticked');
    mabel.installMabel(setup);
    expectStartsOff(places, true, 'a plain second Setup after it');
    await start(places);
    const { on } = await mabel.askMabel('/api/updates');
    /* the code that reads the file comes with PR 1467: what it says is printed, not judged, until then */
    await steps.pluginsArrive();
    say(`started after an unticked install: updates are ${on ? 'on' : 'off'}`);
    await quit(places);
    await steps.removed(places);
    expectStartsOff(places, false, 'after the uninstall');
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
    await untickedInstall(places, setup);
    say('done: Setup writes what was chosen on a first install, and nothing on a second');
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-choices.mjs <report folder>');
await main(path.resolve(report));
process.exit(0);
