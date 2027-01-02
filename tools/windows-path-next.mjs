#!/usr/bin/env node
/*
 * The next release before it is one (docs/specs/windows.md, WINDOWS-30, 31), on a Windows machine
 * GitHub throws away: 2.6.0's own source, built to trust a key made here, is installed and used; it
 * must become today's code by itself with everything kept, and plugins must follow; switched off,
 * nothing may be fetched; a version that doesn't start must be put back; and with the switch off the
 * player installs one from Settings → Updates, whose words are read on the way. The builds are numbered
 * 999, signed with keys that exist only in this process, and stay on this machine.
 *   node tools/windows-path-next.mjs <report folder> <a checkout of 2.6.0, installed>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    aDayOn,
    asIfOff,
    behindTheList,
    fileAskKey,
    fileKeysOf,
    firstCheck,
    namedNewest,
} from './windows-path-follow.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { githubHere } from './windows-path-network.mjs';
import { wordsOfPlugins } from './windows-path-page.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';
import { openUpdatesPage, saysNoUpdates } from './windows-path-updates-page.mjs';

const { MINUTE_MS, say } = steps;
const BEFORE = '999.0.1';
const TODAY = '999.0.2';
const BROKEN = '999.0.3';
const CHOSEN = '999.0.4';
/* a check comes a minute after the start, and a look every minute: two more of each fit in this */
const LONG_ENOUGH_MS = 4 * MINUTE_MS;
const A_DAY_ON_MS = 25 * 60 * MINUTE_MS;

const warn = line => console.log(`::warning title=Windows path::${line}`);

/** Today's code, what ran before it and a version that can't start, all signed with one root key. */
async function makeBuilds(checkout, releases) {
    const keys = throwaway.makeThrowawayKeys(Date.now());
    const here = process.cwd();
    throwaway.stampCheckout(checkout, keys, BEFORE);
    await throwaway.listOlderPlugin(checkout);
    throwaway.buildMabel(checkout);
    const setup = throwaway.packageSetup(checkout, BEFORE);
    throwaway.stampCheckout(here, keys, TODAY);
    throwaway.buildMabel(here);
    throwaway.packageZip(here);
    throwaway.publishHere(here, keys, { version: TODAY, releases });
    throwaway.stampCheckout(here, keys, CHOSEN);
    throwaway.buildMabel(here);
    throwaway.packageZip(here);
    throwaway.publishHere(here, keys, { version: CHOSEN, releases });
    throwaway.breakBuild(here, keys, BROKEN);
    throwaway.publishHere(here, keys, { version: BROKEN, releases });
    say(
        `built ${BEFORE} (2.6.0's source), ${TODAY} and ${CHOSEN} (today's) and ${BROKEN} (can't start)`,
    );
    return setup;
}

const installedFolder = places => path.join(places.data, 'installed');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const filesOfPlugins = places => ({
    installed: path.join(installedFolder(places), 'installed.json'),
    checks: path.join(installedFolder(places), 'plugin-update-state.json'),
});

async function pluginsNow() {
    const { plugins } = await mabel.askMabel('/api/plugins');
    return plugins
        .filter(plugin => plugin.installed)
        .map(({ id, version, installed, files }) => ({
            id,
            version,
            pinAsks: installed.index?.wants ?? [],
            reads: files.grants.map(fileAskKey),
            waiting: installed.update && {
                sha256: installed.update.sha256,
                version: installed.update.version,
                automatic: installed.update.automatic,
                asks: installed.update.wants,
            },
            withMabel: installed.updatesWithMabel !== undefined,
            problem: installed.checkError,
        }));
}

/** The plugins' check after a start writes its time when it has installed what it may. */
async function pluginCheckAfter(places, sinceMs) {
    const { checks } = filesOfPlugins(places);
    await mabel.waitFor(
        "the plugins' own check",
        () => fs.existsSync(checks) && readJson(checks).lastCheckAt >= sinceMs,
        LONG_ENOUGH_MS + 5 * MINUTE_MS,
    );
    const { lastFailure } = readJson(checks);
    if (lastFailure) throw new Error(`the plugins' check failed: ${lastFailure}`);
}

const listOf = checkout =>
    readJson(path.join(checkout, 'packages/daemon/src/install/known-plugins.json')).plugins;
const listedIn = checkout => listOf(checkout).map(({ manifest }) => manifest);

/** WINDOWS-31: the plugins after the first check of the new version, nothing pressed. */
async function pluginsFollow(places, checkout, updatedAt) {
    await pluginCheckAfter(places, updatedAt);
    const after = await pluginsNow();
    const pins = listedIn(process.cwd());
    const found = firstCheck({ before: listedIn(checkout), after, pins });
    say(`plugins after the first check: ${JSON.stringify(found, null, 1)}`);
    const problems = after.filter(plugin => plugin.problem);
    if (problems.length > 0) throw new Error(`plugins say: ${JSON.stringify(problems)}`);
    if (found.wrong.length > 0) throw new Error(found.wrong.join('; '));
    const { id } = throwaway.OLDER_PLUGIN;
    if (!found.arrived.some(told => told.startsWith(`${id} `)))
        throw new Error(
            `${id} did not come by itself. If its newer version now adds a folder, a file, a download or a program (see "waits" above), name a plugin and release in OLDER_PLUGIN, tools/windows-path-throwaway.mjs, whose newer version on the list adds nothing`,
        );
    if (found.waits.length === 0) warn('no newer plugin adds anything to say yes to: not seen');
}

/** What the page says of each plugin with a newer version on the new Mabel's list, or running another
 * than it was installed as. One that updated itself gets updates, whatever it was added from (SETTINGS-312). */
async function whatIsSaid(checkout, browser) {
    const before = listedIn(checkout);
    const now = await pluginsNow();
    const moved = listedIn(process.cwd())
        .map(({ id, name, version }) => ({
            name,
            from: before.find(old => old.id === id)?.version,
            to: now.find(plugin => plugin.id === id)?.version,
            listed: version,
        }))
        .filter(({ from, to, listed }) => from !== listed || from !== to);
    const words = await wordsOfPlugins(
        browser,
        moved.map(({ name }) => name),
    );
    for (const line of words) say(`its page in Settings says: ${line}`);
    const wrong = moved.flatMap((plugin, at) => saysNoUpdates(plugin, words[at]));
    if (wrong.length > 0) throw new Error(wrong.join('; '));
}

function whatTheLogSays(places) {
    const log = fs.readFileSync(path.join(places.app, 'Mabel.log'), 'utf8');
    for (const line of log.split(/\r?\n/).filter(text => text.includes('[plugins]')))
        say(`Mabel.log says: ${line}`);
}

/** A runner can't wait a day, so Mabel's saved times are moved back while it is quit, and it is
 * started again: its plugins' daily check is due. When that start was. */
async function startedADayOn(places) {
    say(mabel.throughTray(places, ['menu', 'quit']));
    await mabel.waitFor(
        'Mabel to leave',
        () => mabel.processesOf(places.app).length === 0,
        MINUTE_MS,
    );
    const files = filesOfPlugins(places);
    const moved = asIfOff(
        { installed: readJson(files.installed), checks: readJson(files.checks) },
        A_DAY_ON_MS,
    );
    for (const name of Object.keys(files))
        fs.writeFileSync(files[name], `${JSON.stringify(moved[name], null, 2)}\n`);
    const startedAt = Date.now();
    mabel.startFromStartMenu(places);
    await steps.comesUp();
    steps.oneMabelRuns(places);
    return startedAt;
}

/** WINDOWS-31: a release newer than the list is seen by the first day's check, and installed by the
 * second's (PLUGINS-111), unless a newer one came out while the run went on. */
async function twoDaysOn(places, github) {
    const list = listOf(process.cwd());
    const repos = list.map(({ id, repo }) => ({ id, repo }));
    const withdrawn = Object.fromEntries(
        list.map(plugin => [plugin.id, plugin.withdrawn?.versions ?? []]),
    );
    const byHash = list.filter(plugin => plugin.withdrawn?.sha256.length > 0).map(({ id }) => id);
    const came = [];
    for (const day of ['a day on', 'two days on']) {
        const before = await pluginsNow();
        const startedAt = await startedADayOn(places);
        await pluginCheckAfter(places, startedAt);
        const asked = github.requests().filter(({ at }) => at >= startedAt);
        const named = namedNewest(asked, repos);
        const found = aDayOn({ before, after: await pluginsNow(), named, withdrawn, byHash });
        say(`${day} (the saved times were moved): ${JSON.stringify({ ...found, named })}`);
        if (found.wrong.length > 0) throw new Error(`${day}: ${found.wrong.join('; ')}`);
        came.push(...found.came);
    }
    if (came.length === 0)
        warn("no release newer than today's list had its day: that it then comes was not seen");
}

/** WINDOWS-31: what waits for a yes arrives once the player gives it, as the page sends it. */
async function theYes(places) {
    const asked = (await pluginsNow()).filter(({ waiting }) => waiting && !waiting.automatic);
    for (const { id, waiting } of asked)
        await mabel.askMabel('/api/plugins/update', {
            pluginId: id,
            sha256: waiting.sha256,
            fileKeys: fileKeysOf(waiting.asks),
        });
    const now = await pluginsNow();
    const missing = asked.filter(
        ({ id, waiting }) => now.find(plugin => plugin.id === id).version !== waiting.version,
    );
    if (missing.length > 0) throw new Error(`after the yes: ${JSON.stringify({ missing, now })}`);
    if (asked.length > 0)
        say(
            `after a yes to each: ${asked.map(({ id, waiting }) => `${id} ${waiting.version}`).join(', ')}`,
        );
    const behind = behindTheList(now, listedIn(process.cwd()));
    if (behind.length > 0) throw new Error(`older than this Mabel's list: ${behind.join('; ')}`);
    say(`all ${now.length} plugins are at their version on this Mabel's list, or past it`);
    await steps.restart(places);
}

const settle = ms => new Promise(resolve => setTimeout(resolve, ms));
const ownRequests = github =>
    github
        .requests()
        .filter(({ from }) => from === 'here')
        .map(({ pathname }) => pathname);
const asksFor = (pathnames, ending) =>
    pathnames.filter(pathname => pathname.endsWith(ending)).length;
const zipsAsked = (github, version) => asksFor(ownRequests(github), `Mabel-${version}-windows.zip`);
const pluginRequests = github => github.requests().filter(({ from }) => from === 'GitHub').length;

const notesOf = version => ({ version, items: [throwaway.TEST_NOTES] });
const UP_TO_DATE = { installed: TODAY, says: 'Up to date.', notes: notesOf(TODAY), press: [] };
const WAS_PUT_BACK = `Mabel ${BROKEN} didn't start, so Mabel ${TODAY} was put back. It won't install by itself again.`;
const CHECK_FAILED = "The check couldn't reach GitHub. It tries again later.";
const PUT_BACK = {
    installed: TODAY,
    says: WAS_PUT_BACK,
    warnings: [WAS_PUT_BACK],
    notes: null,
    press: ['Try again'],
};

/** WINDOWS-34: Settings → Updates, opened now, in a tab of its own. */
async function updatesPageShows(used, when, expected) {
    const page = await openUpdatesPage(used.open.browser);
    try {
        say(`Settings → Updates, ${when}: ${await page.shows(when, expected)}`);
    } finally {
        await page.close();
    }
}

/** WINDOWS-30, 31: switched off, with a newer Mabel out and the plugins' daily check due, nothing at
 * all is asked of GitHub. */
async function offMeansOff(places, github, used) {
    await mabel.askMabel('/api/updates/switch', { on: false });
    github.release(BROKEN);
    const askedBefore = github.requests().length;
    await startedADayOn(places);
    await settle(LONG_ENOUGH_MS);
    const asked = github.requests().slice(askedBefore);
    const now = await mabel.askMabel('/api/updates');
    if (asked.length > 0)
        throw new Error(
            `switched off, it asked for ${asked.map(({ pathname }) => pathname).join(', ')}`,
        );
    if (now.on || now.plugins.on || now.staged || now.installed !== TODAY)
        throw new Error(`switched off, yet: ${JSON.stringify(now)}`);
    say(`switched off, both checks due: in ${LONG_ENOUGH_MS / 1000} s GitHub was asked nothing`);
    await updatesPageShows(used, 'switched off', { ...UP_TO_DATE, on: false });
}

/** WINDOWS-30: a version whose start fails is put back, said, and not tried again. */
async function brokenIsPutBack(places, github, used) {
    const pluginsBefore = pluginRequests(github);
    await mabel.askMabel('/api/updates/switch', { on: true });
    let last = '';
    await mabel.waitFor(
        `${BROKEN} to be tried and put back`,
        async () => {
            const now = await mabel.askIfThere('/api/updates');
            const shown = now ? `${now.installed}, ${JSON.stringify(now.status)}` : 'no answer';
            if (shown !== last) say(`Settings → Updates: ${shown}`);
            last = shown;
            return now?.status.kind === 'put-back' && now.status.version === BROKEN;
        },
        10 * MINUTE_MS,
    );
    /* the launcher's own words: what it set aside is removed once Mabel has recorded it (UPDATES-25) */
    const log = fs.readFileSync(path.join(places.app, 'Mabel.log'), 'utf8');
    for (const line of [throwaway.BROKEN_SAYS, "The update didn't start", 'was put back'])
        if (!log.includes(line)) throw new Error(`Mabel's log doesn't say "${line}"`);
    const tries = zipsAsked(github, BROKEN);
    if (tries !== 1) throw new Error(`${BROKEN} was fetched ${tries} times before it was put back`);
    const askedBefore = ownRequests(github).length;
    await steps.restart(places);
    await settle(LONG_ENOUGH_MS);
    const again = await steps.lookAround(places, used.phone);
    if (again.installed !== TODAY) throw new Error(`runs as ${again.installed}`);
    steps.nothingLost(used.before, again, 'after the version that did not start');
    /* it looked, was told of the broken one again, and left it: else this says nothing */
    const looked = asksFor(ownRequests(github).slice(askedBefore), '/update-manifest.json');
    if (looked === 0) throw new Error(`started again, it never looked for a newer version`);
    if (zipsAsked(github, BROKEN) !== tries)
        throw new Error(`${BROKEN} was fetched again after it was put back`);
    /* the check that was due while the switch was off */
    if (pluginRequests(github) === pluginsBefore)
        throw new Error(
            "switched on, the plugins' check that was due did not come: off is unproved",
        );
    await used.open.shot('put-back');
    say(
        `${BROKEN} did not start, ${TODAY} is back; started again it looked ${looked} time(s) and did not fetch it; the plugins' check came once switched on`,
    );
}

/** WINDOWS-34: one check that finds no release to read, then a good one: the page goes on saying which
 * version was put back, with Try again (UPDATES-26). */
async function saidThroughAFailedCheck(github, used) {
    const page = await openUpdatesPage(used.open.browser);
    /* no such folder: every file of the newest release answers 404 */
    github.release('none');
    await page.press('Check now');
    const failed = await page.shows('a check that failed', {
        ...PUT_BACK,
        on: true,
        says: [WAS_PUT_BACK, CHECK_FAILED],
        warnings: [WAS_PUT_BACK, CHECK_FAILED],
    });
    say(`Settings → Updates, after a check that failed: ${failed}`);
    github.release(BROKEN);
    await page.press('Check now');
    const good = await page.shows('the next good check', { ...PUT_BACK, on: true });
    say(`Settings → Updates, after the next good check: ${good}`);
    await page.close();
}

/** WINDOWS-34: Try again after a put back fetches that version once more, and it is put back again. */
async function triedAgain(github, used) {
    const page = await openUpdatesPage(used.open.browser);
    const tries = zipsAsked(github, BROKEN);
    await page.press('Try again');
    await mabel.waitFor(
        `${BROKEN} to be fetched again`,
        () => zipsAsked(github, BROKEN) === tries + 1,
        2 * MINUTE_MS,
    );
    await mabel.waitFor(
        `${BROKEN} to be put back again`,
        async () => (await mabel.askIfThere('/api/updates'))?.status.kind === 'put-back',
        5 * MINUTE_MS,
    );
    const after = await page.shows('Try again pressed', { ...PUT_BACK, on: true });
    say(`Settings → Updates, Try again pressed on ${BROKEN}: ${after}`);
    await page.close();
}

/** WINDOWS-34: switched off on the page itself, a newer Mabel is looked for, read about and installed
 * by presses alone, and the page left open says what is new in it. */
async function playerDecides(places, github, used) {
    const page = await openUpdatesPage(used.open.browser);
    await page.pressSwitch();
    await page.shows('switched off by a press', { ...PUT_BACK, on: false });
    const { on, plugins } = await mabel.askMabel('/api/updates');
    if (on || plugins.on)
        throw new Error(`the page's switch left Mabel ${on}, plugins ${plugins.on}`);
    const before = await steps.lookAround(places, used.phone);
    github.release(CHOSEN);
    await page.press('Check now');
    const found = await page.shows('Check now pressed', {
        on: false,
        installed: TODAY,
        says: `Mabel ${CHOSEN} is available.`,
        notes: notesOf(CHOSEN),
        press: ['Install'],
    });
    say(`Settings → Updates, switched off, Check now pressed: ${found}`);
    if (zipsAsked(github, CHOSEN) !== 0) throw new Error(`${CHOSEN} was fetched before Install`);
    await page.press('Install');
    await mabel.waitFor(
        `${CHOSEN} to run`,
        async () => (await mabel.askIfThere('/api/updates'))?.installed === CHOSEN,
        5 * MINUTE_MS,
    );
    await steps.updateFoldersSettle(places);
    steps.oneMabelRuns(places);
    const after = await page.shows('Install pressed, the page not touched since', {
        on: false,
        installed: CHOSEN,
        says: 'Up to date.',
        notes: notesOf(CHOSEN),
        press: [],
    });
    say(`Settings → Updates, after Install, by itself: ${after}`);
    await page.close();
    steps.nothingLost(before, await steps.lookAround(places, used.phone), 'after Install');
}

async function thePath(places, report, { github, setup, checkout }) {
    const used = await steps.setUpToUpdate(places, report, setup);
    const updatedAt = Date.now();
    await steps.updateKeepsAll(places, used, { from: BEFORE, expected: TODAY });
    await pluginsFollow(places, checkout, updatedAt);
    await whatIsSaid(checkout, used.open.browser);
    whatTheLogSays(places);
    await updatesPageShows(used, 'switched on, after the update', { ...UP_TO_DATE, on: true });
    await twoDaysOn(places, github);
    await theYes(places);
    await whatIsSaid(checkout, used.open.browser);
    await offMeansOff(places, github, used);
    await brokenIsPutBack(places, github, used);
    await updatesPageShows(used, 'after the version that did not start', { ...PUT_BACK, on: true });
    await saidThroughAFailedCheck(github, used);
    await triedAgain(github, used);
    await playerDecides(places, github, used);
    await used.open.browser.close();
    await steps.uninstall(places);
}

async function main(report, checkout) {
    const places = steps.onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    await steps.fetchFreedoom();
    /* apart from the pictures: it holds the certificate's key */
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-path-github-'));
    const setup = await makeBuilds(checkout, path.join(folder, 'releases'));
    const github = await githubHere(folder);
    try {
        /* read by each Mabel as it starts; the page, the phone and this script never see it */
        process.env.NODE_EXTRA_CA_CERTS = github.authority;
        github.release(TODAY);
        await thePath(places, report, { github, setup, checkout });
    } finally {
        console.log(`asked of github.com:\n${github.lastNotes(120).join('\n')}`);
        github.stop();
    }
    say(
        "done: 2.6.0's source became today's code by itself, a broken version was put back, and Install works",
    );
}

const [report, checkout] = process.argv.slice(2);
if (!report || !checkout)
    throw new Error('usage: windows-path-next.mjs <report folder> <a checkout of 2.6.0>');
await main(path.resolve(report), path.resolve(checkout));
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
