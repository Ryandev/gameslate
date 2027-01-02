#!/usr/bin/env node
/*
 * What holds an update on a real Windows (docs/specs/windows.md, WINDOWS-35, 36), on a machine GitHub
 * throws away: a game Mabel reads, made here and read in a stand-in for an emulator; then an install
 * that Windows refuses, tried again by a press. On the way: the page with no game, a phone paired by
 * its digits, and a plugin's newer release a day later. Every build is today's code, numbered 999.1,
 * signed with keys that exist only in this process, and stays on this machine.
 *   node tools/windows-path-held.mjs <report folder>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    LONG_ENOUGH_MS,
    pluginCheckAfter,
    pluginsNow,
    startedADayOn,
} from './windows-path-days.mjs';
import { looksIn, MADE_UP_FOLDER, MADE_UP_REPO } from './windows-path-github.mjs';
import * as mabel from './windows-path-mabel.mjs';
import * as madeUp from './windows-path-made-up.mjs';
import { githubHere } from './windows-path-network.mjs';
import { readNoGamePage } from './windows-path-no-game.mjs';
import { whoIsPhone } from './windows-path-phone.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';
import { didNotInstall, openUpdatesPage, waitsForGame } from './windows-path-updates-page.mjs';

const { MADE_UP } = madeUp;
const { MINUTE_MS, say } = steps;
const FIRST = '999.1.1';
const HELD = '999.1.2';
const REFUSED = '999.1.3';
const PLUGIN = '1.0.0';
const NEWER_PLUGIN = '1.1.0';

const settle = ms => new Promise(resolve => setTimeout(resolve, ms));
const notesOf = version => ({ version, items: [throwaway.TEST_NOTES] });
const upToDate = version => ({
    on: true,
    installed: version,
    says: 'Up to date.',
    notes: notesOf(version),
    press: [],
});

/** Today's code three times over, as three versions signed with one root key; where Setup is. */
function makeBuilds(releases) {
    const here = process.cwd();
    const keys = throwaway.makeThrowawayKeys(Date.now());
    let setup = null;
    for (const version of [FIRST, HELD, REFUSED]) {
        throwaway.stampCheckout(here, keys, version);
        throwaway.buildMabel(here);
        if (setup === null) setup = throwaway.packageSetup(here, version);
        else throwaway.packageZip(here);
        throwaway.publishHere(here, keys, { version, releases });
    }
    say(`built today's code as ${FIRST}, ${HELD} and ${REFUSED}`);
    return setup;
}

/** The made-up plugin from its address, confirmed by the hash the page would show. */
async function addPlugin() {
    const url = `https://github.com/${MADE_UP_REPO}`;
    const { preview } = await mabel.askMabel('/api/plugins/preview', { url });
    await mabel.askMabel('/api/plugins/install', { url, sha256: preview.sha256 });
    const added = (await pluginsNow()).find(({ id }) => id === MADE_UP.plugin);
    if (added?.version !== PLUGIN) throw new Error(`added: ${JSON.stringify(added)}`);
    say(`the made-up plugin was added from its address, ${PLUGIN}`);
}

const gameRead = async () => (await mabel.askIfThere('/healthz'))?.activeGameId ?? null;

/** The game starts, the page asks, Allow is pressed in it, and the game is read. */
async function gameIsRead(places, used, game) {
    madeUp.placeDisc(places.home, game.disc);
    const emulator = madeUp.startEmulator(game.parts, game.disc);
    await emulator.ready;
    const { page } = used.open;
    const question = page.getByRole('dialog', { name: `Read ${MADE_UP.title}?` });
    await question.waitFor({ timeout: 2 * MINUTE_MS });
    say(`the page asks: ${(await question.innerText()).replace(/\s*\n\s*/g, ' | ')}`);
    await used.open.shot('asks');
    if ((await gameRead()) !== null) throw new Error('the game was read before the answer');
    await question.getByRole('button', { name: 'Allow', exact: true }).click();
    await mabel.waitFor(
        'the game to be read',
        async () => (await gameRead()) === MADE_UP.game,
        MINUTE_MS,
    );
    await question.waitFor({ state: 'detached', timeout: MINUTE_MS });
    await mabel.waitFor(
        'the page to leave "Ready when you are"',
        async () => !(await used.open.words()).includes('Ready when you are'),
        MINUTE_MS,
    );
    /* the first time a game is read, its page asks how much to show */
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: MINUTE_MS });
    await used.open.shot('reads');
    say(mabel.throughTray(places, ['--status', `Watching ${MADE_UP.title}`, 'menu']));
    say('Allow pressed in Edge: the game is read, and the tray names it');
    return emulator;
}

/** WINDOWS-35: with a game read, a newer Mabel is fetched and waits; once it ends it installs. */
async function heldWhileRead(places, github, used, game) {
    const emulator = await gameIsRead(places, used, game);
    github.release(HELD);
    /* a tab beside the page that answered: a new device would be asked how much to show, over Settings */
    const page = await openUpdatesPage(used.open.profile);
    try {
        await page.press('Check now');
        const waits = waitsForGame({ installed: FIRST, version: HELD });
        const held = await page.shows('while the game is read', waits);
        say(`Settings → Updates, while the game is read: ${held}`);
        await page.shot(used.picture('updates-wait'));
        await settle(LONG_ENOUGH_MS);
        const still = await mabel.askMabel('/api/updates');
        if (still.installed !== FIRST || still.staged?.version !== HELD)
            throw new Error(`a game is read, yet: ${JSON.stringify(still)}`);
        if ((await gameRead()) !== MADE_UP.game) throw new Error('the game was no longer read');
        for (const tab of used.open.profile.pages())
            if ((await tab.getByRole('dialog').count()) > 0)
                throw new Error('a tab asks something again that was answered');
        say(`${LONG_ENOUGH_MS / 1000} s on, ${HELD} still waits and the game is still read`);
        await emulator.close();
        await steps.updatesByItself(FIRST, HELD);
        await steps.updateFoldersSettle(places);
        steps.oneMabelRuns(places);
        const after = await page.shows('the game closed, nothing pressed', upToDate(HELD));
        say(`Settings → Updates, after the game: ${after}`);
    } finally {
        await page.close();
    }
}

/* a program whose own folder is Mabel's app folder: Windows moves no such folder */
async function holdApp(places) {
    const holder = spawn(
        process.execPath,
        ['-e', "console.log('here'); setInterval(() => {}, 1000);"],
        {
            cwd: path.join(places.app, 'app'),
            stdio: ['ignore', 'pipe', 'inherit'],
        },
    );
    const ended = new Promise(resolve => holder.once('exit', resolve));
    await new Promise((resolve, reject) => {
        holder.stdout.once('data', resolve);
        holder.once('error', reject);
    });
    return {
        letGo: async () => {
            holder.kill();
            await ended;
        },
    };
}

/** WINDOWS-36: Mabel's folder can't be moved, so the version before starts again and the page says so,
 * for as long as it is so; let go, Try again installs it. */
async function refusedThenTriedAgain(places, github, used) {
    const holder = await holdApp(places);
    github.release(REFUSED);
    const page = await openUpdatesPage(used.open.browser);
    const failed = didNotInstall({ installed: HELD, version: REFUSED });
    try {
        await page.press('Check now');
        await mabel.waitFor(
            `${REFUSED} to be refused by Windows`,
            async () => (await mabel.askIfThere('/api/updates'))?.status.kind === 'install-failed',
            5 * MINUTE_MS,
        );
        /* the looks are counted from the refusal, not from after the page's words and its picture */
        const lookedBefore = looksIn(github.requests());
        const log = fs.readFileSync(path.join(places.app, 'Mabel.log'), 'utf8');
        if (!log.includes("The update waits: the running build couldn't be moved aside."))
            throw new Error("Mabel's log doesn't say that its folder couldn't be moved");
        const first = await page.shows('the install refused', failed);
        say(`Settings → Updates, the install refused: ${first}`);
        await page.shot(used.picture('updates-refused'));
        await settle(LONG_ENOUGH_MS);
        const looked = looksIn(github.requests()) - lookedBefore;
        if (looked === 0)
            throw new Error('no check came while the refusal stood: nothing was seen');
        const later = await page.shows('the install refused, after the next check', failed);
        say(
            `Settings → Updates, ${LONG_ENOUGH_MS / 1000} s on, Mabel having looked ${looked} time(s): ${later}`,
        );
        await holder.letGo();
        await page.press('Try again');
        await mabel.waitFor(
            `${REFUSED} to run`,
            async () => (await mabel.askIfThere('/api/updates'))?.installed === REFUSED,
            5 * MINUTE_MS,
        );
        await steps.updateFoldersSettle(places);
        steps.oneMabelRuns(places);
        const after = await page.shows('Try again pressed', upToDate(REFUSED));
        say(`Settings → Updates, after Try again: ${after}`);
    } finally {
        await holder.letGo();
        await page.close();
    }
}

/** WINDOWS-35: a newer release of the plugin is seen by one day's check and installed by the next's. */
async function pluginAfterItsDay(places, releases, game) {
    madeUp.publishPlugin(releases, madeUp.makePlugin(game.parts, game.disc, NEWER_PLUGIN));
    const ours = async () => (await pluginsNow()).find(({ id }) => id === MADE_UP.plugin);
    const seen = [];
    for (const day of ['the first day', 'the next day']) {
        const startedAt = await startedADayOn(places);
        await pluginCheckAfter(places, startedAt);
        const now = await ours();
        seen.push({ version: now?.version, waits: now?.waiting?.version ?? null });
        say(`${day} (the saved times were moved): ${JSON.stringify(now)}`);
    }
    const expected = [
        { version: PLUGIN, waits: NEWER_PLUGIN },
        { version: NEWER_PLUGIN, waits: null },
    ];
    if (JSON.stringify(seen) !== JSON.stringify(expected))
        throw new Error(`the plugin's two days: ${JSON.stringify(seen)}`);
    await steps.pluginsArrive();
    say(`the made-up plugin went to ${NEWER_PLUGIN} by itself on its second day`);
}

async function thePath(places, report, { github, setup, game }) {
    const open = await steps.setUp(places, report, setup);
    for (const told of await readNoGamePage(open.browser)) say(`no game: ${told}`);
    await open.shot('no-game');
    const phone = await steps.pairThePhone(places, { byDigits: true });
    const used = { open, phone, picture: name => path.join(report, `${name}.png`) };
    await addPlugin();
    await heldWhileRead(places, github, used, game);
    await refusedThenTriedAgain(places, github, used);
    await pluginAfterItsDay(places, path.join(github.releases, MADE_UP_FOLDER), game);
    const asker = await whoIsPhone(phone.target, phone.cookie);
    if (asker !== 'paired') throw new Error(`the phone paired by its digits is now ${asker}`);
    await open.browser.close();
    await steps.removed(places);
}

async function main(report) {
    const places = steps.onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    const parts = await madeUp.madeUpParts();
    const game = { parts, disc: madeUp.makeDisc(parts) };
    /* apart from the pictures: it holds the certificate's key */
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-path-github-'));
    const releases = path.join(folder, 'releases');
    const setup = makeBuilds(releases);
    madeUp.publishPlugin(
        path.join(releases, MADE_UP_FOLDER),
        madeUp.makePlugin(parts, game.disc, PLUGIN),
    );
    const github = await githubHere(folder);
    try {
        /* read by each Mabel as it starts; the page, the phone and this script never see it */
        process.env.NODE_EXTRA_CA_CERTS = github.authority;
        github.release(FIRST);
        await thePath(places, report, { github, setup, game });
    } finally {
        console.log(`asked of github.com:\n${github.lastNotes(120).join('\n')}`);
        github.stop();
    }
    say('done: an update waited for a game, and one Windows refused was installed by Try again');
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-held.mjs <report folder>');
await main(path.resolve(report));
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
