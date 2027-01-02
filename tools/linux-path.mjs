#!/usr/bin/env node
/*
 * Mabel updating itself on a real Linux (docs/specs/linux-install.md, LINUXINSTALL-76 to 78), on a PC
 * that is thrown away: today's code is installed as its player would have it, its units as released,
 * and is then offered newer versions: one that is fine, one that ends, one that is slow, one that never
 * answers, and one whose update is cut by the power and then slept through.
 *   node tools/linux-path.mjs <report folder> <the pinned Node, unpacked>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright';
import * as arch from './linux-path-arch.mjs';
import { makeVersions, SLOW_SECONDS } from './linux-path-builds.mjs';
import { found, neverChecked, putBack, upToDate } from './linux-path-pages.mjs';
import { askIfThere, askMabel, waitFor } from './windows-path-ask.mjs';
import { makeCertificates } from './windows-path-network.mjs';
import { buildMabel, makeThrowawayKeys } from './windows-path-throwaway.mjs';
import {
    openUpdatesPage,
    readUpdatesPage,
    updatesPageProblems,
} from './windows-path-updates-page.mjs';

const MINUTE_MS = 60_000;
const FIRST = '999.0.1';
const GOOD = '999.0.2';
const CRASHES = '999.0.3';
const SLOW = '999.0.4';
const SILENT = '999.0.5';
const CUT = '999.0.6';
const VERSIONS = {
    [FIRST]: 'plain',
    [GOOD]: 'plain',
    [CRASHES]: 'crashes',
    [SLOW]: 'slow',
    [SILENT]: 'silent',
    [CUT]: 'slow',
};
/* one the player chose, so that there is something of theirs to keep: the smallest */
const PLUGIN = 'dreamcast';
/* Mabel's first look comes a minute after its start */
const LONG_ENOUGH_MS = 200_000;

const started = performance.now();
const say = line =>
    console.log(
        `[${String(Math.round((performance.now() - started) / 1000)).padStart(5)} s] ${line}`,
    );
const settle = ms => new Promise(resolve => setTimeout(resolve, ms));

/** LINUXINSTALL-76: installed by the release's own installer, with the switch off. */
async function install(releases, nodeFolder) {
    const [, , nodeSha] = fs.readFileSync('deploy/linux/node-pin', 'utf8').trim().split(' ');
    arch.give(path.join(releases, FIRST, `mabel-${FIRST}.tar.gz`), 'mabel.tar.gz');
    arch.give(nodeFolder, 'node');
    arch.asPlayer('mkdir', '-p', '.ssh');
    arch.asPlayer('touch', '.ssh/a-key');
    arch.asPlayer('tar', '-xzf', 'mabel.tar.gz');
    const said = arch.asPlayer(
        ...['sh', `mabel-${FIRST}/install-release.sh`, '--node', `${arch.HOME}/node`],
        ...['--node-sha256', nodeSha, '--plugins', PLUGIN, '--no-updates'],
    );
    console.log(said);
}

/** LINUXINSTALL-76: the units are the release's, nothing added, and the sandbox holds round Mabel. */
function unitsAreTheReleases() {
    const own = name => arch.asPlayer('cat', `.config/systemd/user/${name}`);
    for (const name of ['mabel-update.service', 'mabel-update.path'])
        if (own(name) !== fs.readFileSync(`deploy/linux/${name}`, 'utf8').trim())
            throw new Error(`${name} is not the release's`);
    const added = arch.ofMabel(
        ...['show', '-p', 'DropInPaths', '--value'],
        ...['mabel.service', 'mabel-update.service', 'mabel-update.path'],
    );
    if (added.trim() !== '') throw new Error(`something is added to the units: ${added}`);
    const pid = arch.ofMabel('show', '-p', 'MainPID', '--value', 'mabel.service');
    /* root's own rights would pass any file's: what stops it here is how the service sees the disk */
    const inside = script =>
        arch.asRoot('nsenter', '--target', pid, '--mount', 'sh', '-c', `${script} || true`);
    const wrote = inside(
        `for file in ${arch.DATA}/mabel.mjs ${arch.HOME}/.bashrc; do (: >> $file) 2> /dev/null && echo $file; done`,
    );
    if (wrote !== '') throw new Error(`the service can write ${wrote}`);
    if (inside(`ls ${arch.HOME}/.ssh`).includes('a-key'))
        throw new Error("the service sees the player's keys");
    say("the units are the release's, and the service can't write its program or see .ssh");
}

const hasPlugin = async () =>
    (await askIfThere('/api/plugins'))?.plugins.some(
        ({ id, installed }) => id === PLUGIN && installed,
    );

const configNow = () => arch.asPlayer('cat', '.config/mabel/config.json');

/** One version in, answering as the player's, nothing of a swap left and the settings as they were. */
async function isWhole(version, config) {
    const now = await askMabel('/api/updates');
    if (now.installed !== version) throw new Error(`runs as ${now.installed}, not ${version}`);
    const record = arch.asPlayer('cat', `${arch.DATA}/.mabel-version`);
    if (record !== version) throw new Error(`the version record says ${record}`);
    const left = arch
        .asPlayer('ls', '-A', arch.DATA)
        .split('\n')
        .filter(name => /^\.(old|new)-|^\.swap$|^HOW-TO/.test(name));
    if (left.length > 0) throw new Error(`left behind: ${left.join(', ')}`);
    if (configNow() !== config) throw new Error('the settings changed');
    if (!(await hasPlugin())) throw new Error(`the plugin ${PLUGIN} is gone`);
    arch.ofMabel('is-active', 'mabel.service', 'mabel-update.path');
}

/** Waits for the updater's word on a version, telling each change of it on the way. */
async function comesTo(version, kind, why, budgetMs) {
    let last = '';
    const result = await waitFor(
        `${version} to be ${kind}${why ? ` (${why})` : ''}`,
        async () => {
            const now = await askIfThere('/api/updates');
            const shown = now
                ? `${now.installed}, ${JSON.stringify(now.linux.result?.outcome)}`
                : 'no answer';
            if (shown !== last) say(`Mabel says: ${shown}`);
            last = shown;
            const outcome = now?.linux.result?.outcome;
            return outcome?.kind === kind && outcome.version === version ? outcome : null;
        },
        budgetMs,
    );
    if (result.why !== why) throw new Error(`${version}: ${result.why}, not ${why}`);
}

async function main(report, nodeFolder) {
    arch.refuseOutsideLinuxActions(process.platform, process.env);
    fs.mkdirSync(report, { recursive: true });
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-linux-path-'));
    const at = name => path.join(folder, name);
    const authority = makeCertificates(at('certificates'), 'openssl');
    const keys = makeThrowawayKeys(Date.now());
    buildMabel(process.cwd());
    makeVersions(process.cwd(), keys, {
        versions: VERSIONS,
        authority: fs.readFileSync(authority, 'utf8'),
        releases: at('releases'),
        work: at('work'),
    });
    const github = await arch.githubForArch({
        releases: at('releases'),
        certificates: at('certificates'),
        folder,
    });
    try {
        say(`the PC is up: Arch, ${await arch.startThePc()}`);
        await install(at('releases'), nodeFolder);
        say(`${FIRST} is installed and answers`);
        unitsAreTheReleases();
        await waitFor(`the plugin ${PLUGIN} to arrive`, hasPlugin, 5 * MINUTE_MS);
        await thePath(github, report);
    } catch (error) {
        arch.lastWords();
        throw error;
    } finally {
        console.log(`asked of github.com:\n${github.lastNotes(120).join('\n')}`);
        github.stop();
    }
    say('done: every update went as it should');
}

/** The page left open all the while, how to read it and keep a picture of it, and the settings as they were. */
async function openedPage(browser, report) {
    const page = await openUpdatesPage(browser);
    const [tab] = browser.contexts().flatMap(context => context.pages());
    return {
        page,
        config: configNow(),
        readsNow: () => tab.evaluate(`(${readUpdatesPage.toString()})(document)`),
        picture: name => page.shot(path.join(report, `${name}.png`)),
        reads: async (when, expected) => {
            const seen = await page.shows(when, expected);
            say(`Settings → Updates, ${when}: ${seen}`);
        },
    };
}

/** LINUXINSTALL-77: switched off with a newer version out, nothing at all is asked of github.com, and the page
 * says so: nothing of the plugins either, which were never checked (UPDATES-45). */
async function offMeansOff({ readsNow }, github) {
    github.release(GOOD);
    const askedBefore = github.requests().length;
    await settle(LONG_ENOUGH_MS);
    const asked = github
        .requests()
        .slice(askedBefore)
        .map(({ pathname }) => pathname);
    if (asked.length > 0) throw new Error(`switched off, it asked for ${asked.join()}`);
    const seen = await readsNow();
    const problems = updatesPageProblems(seen, { ...neverChecked(FIRST), plugins: null });
    if (problems.length > 0) throw new Error(`switched off, the page: ${problems.join('; ')}`);
    say(`Settings → Updates, switched off: ${JSON.stringify(seen)}`);
    say(`switched off: in ${LONG_ENOUGH_MS / 1000} s github.com was asked nothing`);
}

/** With the switch off: looked for, read about and installed by presses alone. */
async function playerInstalls({ page, reads }, github, { installed, version }) {
    github.release(version);
    await page.press('Check now');
    await reads(`${version} found`, found({ installed, version }));
    await page.press('Install');
}

async function goodGoesIn(open, github) {
    await playerInstalls(open, github, { installed: FIRST, version: GOOD });
    await comesTo(GOOD, 'installed', undefined, 5 * MINUTE_MS);
    await isWhole(GOOD, open.config);
    await open.reads(
        'Install pressed, the page not touched since',
        upToDate({ on: false, installed: GOOD }),
    );
    await open.picture('installed');
}

async function crashIsPutBack(open, github) {
    await playerInstalls(open, github, { installed: GOOD, version: CRASHES });
    await comesTo(CRASHES, 'put-back', 'crashed', 5 * MINUTE_MS);
    await isWhole(GOOD, open.config);
    const page = putBack({ on: false, installed: GOOD, version: CRASHES, why: 'crashed' });
    await open.reads('after the version that ended', page);
    await open.picture('put-back');
}

/** The switch pressed on. Its answer for the plugins is saved among the settings, and nothing else there
 * changes; what they are now is what the updates after it must leave alone. */
async function switchOn(open) {
    await open.page.pressSwitch();
    const wanted = { ...JSON.parse(open.config), checkForPluginUpdates: true };
    const isSaved = () => isDeepStrictEqual(JSON.parse(configNow()), wanted);
    await waitFor('the switch alone to change in the settings', isSaved, MINUTE_MS);
    open.config = configNow();
}

/** Switched on, which looks and asks at once; the new one answers after 100 s. */
async function slowIsWaitedFor(open, github) {
    github.release(SLOW);
    await switchOn(open);
    await comesTo(SLOW, 'installed', undefined, 8 * MINUTE_MS);
    await isWhole(SLOW, open.config);
    await open.reads('switched on, after a slow start', upToDate({ on: true, installed: SLOW }));
}

async function silentIsPutBack(open, github) {
    github.release(SILENT);
    await open.page.press('Check now');
    await comesTo(SILENT, 'put-back', 'no-answer', 12 * MINUTE_MS);
    await isWhole(SLOW, open.config);
    const page = putBack({ on: true, installed: SLOW, version: SILENT, why: 'no-answer' });
    await open.reads('after the version that never answered', page);
    await open.picture('no-answer');
}

/** LINUXINSTALL-78: the power goes with the new version in and not yet answering. */
async function powerIsCut(open, github) {
    github.release(CUT);
    await open.page.press('Check now');
    await halfWay(CUT);
    await arch.powerCut();
    say(`the power was cut with ${CUT} in and not yet answering`);
    await comesTo(CUT, 'put-back', 'interrupted', 8 * MINUTE_MS);
    await isWhole(SLOW, open.config);
    const page = putBack({ on: true, installed: SLOW, version: CUT, why: 'interrupted' });
    await open.reads('after the power cut', page);
    await open.picture('power-cut');
}

/** LINUXINSTALL-78: one that was stopped is tried again by itself (LINUXINSTALL-63), and this time the PC
 * stands still, for longer than the installer waits for an answer. Most of the new version's start comes
 * after it, so it goes in only because that time is given back. */
async function sleptThrough(open) {
    await halfWay(CUT);
    await arch.asleepFor(arch.ASLEEP_MS);
    say(`stood still for ${arch.ASLEEP_MS / 1000} s while ${CUT} was starting`);
    const wokeAt = performance.now();
    await comesTo(CUT, 'installed', undefined, 5 * MINUTE_MS);
    const secondsAfter = Math.round((performance.now() - wokeAt) / 1000);
    if (secondsAfter < SLOW_SECONDS / 2)
        throw new Error(
            `${CUT} was in ${secondsAfter} s after the standstill, which proves nothing of it`,
        );
    say(`${CUT} went in ${secondsAfter} s after the standstill`);
    await isWhole(CUT, open.config);
    await open.reads('after the sleep', upToDate({ on: true, installed: CUT }));
}

async function thePath(github, report) {
    const browser = await chromium.launch();
    const open = await openedPage(browser, report);
    try {
        await offMeansOff(open, github);
        await goodGoesIn(open, github);
        await crashIsPutBack(open, github);
        await slowIsWaitedFor(open, github);
        await silentIsPutBack(open, github);
        await powerIsCut(open, github);
        await sleptThrough(open);
    } catch (error) {
        await open.picture('failed');
        throw error;
    }
    await browser.close();
}

/** Until a version's files are all in, its service started, and the installer waits for its answer: the
 * version record goes in after the other files, with the service stopped. */
const halfWay = version =>
    waitFor(
        `${version} to be half-way`,
        () =>
            arch.playerCan('test', '-f', `${arch.DATA}/.swap/mark`) &&
            arch.playerCan('grep', '-qxF', version, `${arch.DATA}/.mabel-version`) &&
            arch.playerCan('systemctl', '--user', 'is-active', '--quiet', 'mabel.service'),
        8 * MINUTE_MS,
    );

const [report, nodeFolder] = process.argv.slice(2);
if (!report || !nodeFolder)
    throw new Error('usage: linux-path.mjs <report folder> <the pinned Node, unpacked>');
await main(path.resolve(report), path.resolve(nodeFolder));
/* the browser may still hold handles: everything is checked by now */
process.exit(0);
