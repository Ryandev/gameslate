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
import { asIfOff, dueAfterADay, firstCheck } from './windows-path-follow.mjs';
import { isOlder } from './windows-path-judge.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { githubHere } from './windows-path-network.mjs';
import * as steps from './windows-path-steps.mjs';
import * as throwaway from './windows-path-throwaway.mjs';

const { MINUTE_MS, say } = steps;
const BEFORE = '999.0.1';
const TODAY = '999.0.2';
const BROKEN = '999.0.3';
/* a check comes a minute after the start, and a look every minute: two more of each fit in this */
const LONG_ENOUGH_MS = 4 * MINUTE_MS;
const A_DAY_ON_MS = 25 * 60 * MINUTE_MS;
/* Not in Mabel yet: a plugin goes to the newer pin of its own Mabel's list at the first check (#1434,
 * decided 2027-01-01). Until it is, staying behind is reported, not failed; then this line goes. */
const PIN_AT_ONCE_IS_BUILT = false;

const warn = line => console.log(`::warning title=Windows path::${line}`);

/** Today's code, what ran before it and a version that can't start, all signed with one root key. */
function makeBuilds(checkout, releases) {
    const keys = throwaway.makeThrowawayKeys(Date.now());
    const here = process.cwd();
    throwaway.stampCheckout(checkout, keys, BEFORE);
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

const words = permission => permission.label ?? JSON.stringify(permission);

async function pluginsNow() {
    const { plugins } = await mabel.askMabel('/api/plugins');
    return plugins
        .filter(plugin => plugin.installed)
        .map(({ id, version, installed }) => ({
            id,
            version,
            pinAsks: (installed.index?.wants ?? []).map(words),
            waiting: installed.update && {
                version: installed.update.version,
                automatic: installed.update.automatic,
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

/** WINDOWS-31: the plugins after the first check of the new version, nothing pressed. */
async function pluginsFollow(places, before, updatedAt) {
    await pluginCheckAfter(places, updatedAt);
    const index = readJson(
        path.join(process.cwd(), 'packages/daemon/src/install/known-plugins.json'),
    );
    const pins = Object.fromEntries(index.plugins.map(plugin => [plugin.id, plugin.version]));
    const after = await pluginsNow();
    const found = firstCheck({ before: before.plugins, after, pins });
    say(`plugins after the first check: ${JSON.stringify(found)}`);
    const problems = after.filter(plugin => plugin.problem);
    if (problems.length > 0) throw new Error(`plugins say: ${JSON.stringify(problems)}`);
    if (found.wrong.length > 0) throw new Error(found.wrong.join('; '));
    if (found.arrived.length + found.stayed.length === 0)
        throw new Error("today's list names no newer plugin than 2.6.0's: nothing was seen");
    if (found.stayed.length > 0) {
        const told = `plugins stay behind this Mabel's own list: ${found.stayed.join('; ')}`;
        if (PIN_AT_ONCE_IS_BUILT) throw new Error(told);
        warn(`KNOWN, #1434: ${told}`);
    } else if (!PIN_AT_ONCE_IS_BUILT) warn('#1434 is in: PIN_AT_ONCE_IS_BUILT can go');
    if (found.newerWaits.length === 0)
        warn("no plugin has a release newer than today's list: that it waits was not seen");
}

/** WINDOWS-31: a runner can't wait a day, so Mabel's saved times are moved back while it is quit. */
async function aDayLater(places) {
    const due = dueAfterADay(await pluginsNow());
    if (due.length === 0) {
        warn('no plugin waits for its day, so what a day later brings was not seen');
        return;
    }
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
    await pluginCheckAfter(places, startedAt);
    const now = await pluginsNow();
    const late = due.filter(({ id, version }) =>
        isOlder(now.find(plugin => plugin.id === id).version, version),
    );
    if (late.length > 0)
        throw new Error(`a day on, still waiting: ${JSON.stringify({ late, now })}`);
    say(
        `as if the PC had been off for 25 hours (the saved times were moved): ${due.map(({ id, version }) => `${id} ${version}`).join(', ')} installed by itself ${Math.round((Date.now() - startedAt) / 1000)} s after the start`,
    );
}

const settle = ms => new Promise(resolve => setTimeout(resolve, ms));
const ownRequests = github =>
    github
        .requests()
        .filter(({ from }) => from === 'here')
        .map(({ pathname }) => pathname);
const zipsAsked = (github, version) =>
    ownRequests(github).filter(pathname => pathname.endsWith(`Mabel-${version}-windows.zip`))
        .length;

/** WINDOWS-30: switched off, a newer version is neither asked for nor installed. */
async function offMeansOff(places, github) {
    await mabel.askMabel('/api/updates/switch', { on: false });
    github.release(BROKEN);
    const askedBefore = ownRequests(github).length;
    await steps.restart(places);
    await settle(LONG_ENOUGH_MS);
    const asked = ownRequests(github).slice(askedBefore);
    const now = await mabel.askMabel('/api/updates');
    if (asked.length > 0) throw new Error(`switched off, it asked for ${asked.join(', ')}`);
    if (now.on || now.staged || now.installed !== TODAY)
        throw new Error(`switched off, yet: ${JSON.stringify(now)}`);
    say(`switched off and started again: in ${LONG_ENOUGH_MS / 1000} s it asked for no update`);
}

/** WINDOWS-30: a version whose start fails is put back, said, and not tried again. */
async function brokenIsPutBack(places, github, used) {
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
    if (!fs.existsSync(path.join(places.app, 'update', 'failed')))
        throw new Error('the version that did not start was not set aside');
    const tries = zipsAsked(github, BROKEN);
    if (tries !== 1) throw new Error(`${BROKEN} was fetched ${tries} times before it was put back`);
    await steps.restart(places);
    await settle(LONG_ENOUGH_MS);
    const again = await steps.lookAround(places, used.phone);
    if (again.installed !== TODAY) throw new Error(`runs as ${again.installed}`);
    steps.nothingLost(used.before, again, 'after the version that did not start');
    const after = zipsAsked(github, BROKEN);
    if (after !== tries) throw new Error(`${BROKEN} was fetched again after it was put back`);
    await used.open.shot('put-back');
    say(`${BROKEN} did not start, ${TODAY} is back, and it is not tried again`);
}

async function thePath(places, report, { github, setup }) {
    const used = await steps.setUpToUpdate(places, report, setup);
    const updatedAt = Date.now();
    await steps.updateKeepsAll(places, used, { from: BEFORE, expected: TODAY });
    await pluginsFollow(places, used.before, updatedAt);
    await aDayLater(places);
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
    const setup = makeBuilds(checkout, path.join(folder, 'releases'));
    const github = await githubHere(folder);
    try {
        /* read by each Mabel as it starts; the page, the phone and this script never see it */
        process.env.NODE_EXTRA_CA_CERTS = github.authority;
        github.release(TODAY);
        await thePath(places, report, { github, setup });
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
