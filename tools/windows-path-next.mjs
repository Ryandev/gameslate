#!/usr/bin/env node
/*
 * The next release before it is one (docs/specs/windows.md, WINDOWS-30, 31), on a Windows machine
 * GitHub throws away: 2.6.0's own source, built to trust a key made here, is installed and used; it
 * must become today's code by itself with everything kept, and plugins must follow; switched off,
 * nothing may be fetched; and a version that doesn't start must be put back. The builds are numbered
 * 999, signed with keys that exist only in this process, and stay on this machine.
 *   node tools/windows-path-next.mjs <report folder> <a checkout of 2.6.0, installed>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    asIfOff,
    behindTheList,
    dueAfterADay,
    fileAskKey,
    fileKeysOf,
    firstCheck,
} from './windows-path-follow.mjs';
import { isOlder } from './windows-path-judge.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { githubHere } from './windows-path-network.mjs';
import { wordsOfPlugins } from './windows-path-page.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';

const { MINUTE_MS, say } = steps;
const BEFORE = '999.0.1';
const TODAY = '999.0.2';
const BROKEN = '999.0.3';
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
    throwaway.breakBuild(here, keys, BROKEN);
    throwaway.publishHere(here, keys, { version: BROKEN, releases });
    say(`built ${BEFORE} (2.6.0's source), ${TODAY} (today's) and ${BROKEN} (can't start)`);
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

const listedIn = checkout =>
    readJson(path.join(checkout, 'packages/daemon/src/install/known-plugins.json')).plugins.map(
        ({ manifest }) => manifest,
    );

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

/** What the page and the log say of each plugin with a newer version on the new Mabel's list. */
async function whatIsSaid(places, checkout, browser) {
    const before = listedIn(checkout);
    const moved = listedIn(process.cwd()).filter(
        ({ id, version }) => before.find(old => old.id === id)?.version !== version,
    );
    const words = await wordsOfPlugins(
        browser,
        moved.map(({ name }) => name),
    );
    for (const line of words) say(`its page in Settings says: ${line}`);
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
 * second's (PLUGINS-111). */
async function twoDaysOn(places) {
    const came = [];
    for (const day of ['a day on', 'two days on']) {
        const due = dueAfterADay(await pluginsNow());
        await pluginCheckAfter(places, await startedADayOn(places));
        const now = await pluginsNow();
        const late = due.filter(({ id, version }) =>
            isOlder(now.find(plugin => plugin.id === id).version, version),
        );
        if (late.length > 0)
            throw new Error(`${day}, still waiting: ${JSON.stringify({ late, now })}`);
        came.push(...due.map(({ id, version }) => `${id} ${version}`));
        say(`${day} (the saved times were moved): ${came.join(', ') || 'nothing was due'}`);
    }
    if (came.length === 0)
        warn("no plugin has a release newer than today's list: that it waits a day was not seen");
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

/** WINDOWS-30, 31: switched off, with a newer Mabel out and the plugins' daily check due, nothing at
 * all is asked of GitHub. */
async function offMeansOff(places, github) {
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

async function thePath(places, report, { github, setup, checkout }) {
    const used = await steps.setUpToUpdate(places, report, setup);
    const updatedAt = Date.now();
    await steps.updateKeepsAll(places, used, { from: BEFORE, expected: TODAY });
    await pluginsFollow(places, checkout, updatedAt);
    await whatIsSaid(places, checkout, used.open.browser);
    await twoDaysOn(places);
    await theYes(places);
    await offMeansOff(places, github);
    await brokenIsPutBack(places, github, used);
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
        console.log(
            `asked of github.com: ${JSON.stringify(github.requests().slice(-60), null, 1)}`,
        );
        github.stop();
    }
    say("done: 2.6.0's source became today's code by itself, and a broken version was put back");
}

const [report, checkout] = process.argv.slice(2);
if (!report || !checkout)
    throw new Error('usage: windows-path-next.mjs <report folder> <a checkout of 2.6.0>');
await main(path.resolve(report), path.resolve(checkout));
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
