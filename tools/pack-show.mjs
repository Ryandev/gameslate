#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { portPicker } from './demo-daemon.mjs';
import { startOpenDaemon } from './demo-open-daemon.mjs';
import { launchWebkit } from './demo-webkit.mjs';
import { linkProblems } from './links-in.mjs';
import { outGitProblem } from './pack-show-git.mjs';
import { makeHome } from './pack-show-home.mjs';
import { stageMaps } from './pack-show-maps.mjs';
import { stopOnSignals } from './stop-on-signals.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import {
    absoluteOptions,
    folderProblems,
    parseArgs,
    parseStatesFile,
    sheetHtml,
    sheetPlan,
    SCREENS,
} from './pack-show-plan.mjs';
import { openPanel, PANEL_LABEL, panelTabs } from './ui-check-nav.mjs';

/*
 * `node tools/pack-show.mjs`: a pack's pages without the game (docs/specs/pack-show.md, #1189). A daemon of
 * its own (its own port, home and data folder, never a game running here) plays each state of a file, the app
 * is opened on a phone and an iPad in WebKit, and one labelled sheet per screen size is written. A developer's
 * tool: nothing a player runs, and no shipped file names it. Needs `yarn build` first (the bundle and the web app).
 *
 *   node tools/pack-show.mjs --plugin <dist/id> --states <file> --maps <folder> \
 *       --tabs map,inventory,missions,reference --spoilers found|left|all --out <folder> [--data <new folder>]
 *
 * The sheets are made from the player's game files (their maps), so `--out` is refused inside a git work tree
 * that does not ignore it, and a folder with a link in it is refused for `--maps` and `--plugin` (PACKSHOW-21, 24).
 * Killed (Ctrl-C, `kill`, a closed terminal), it stops its daemon and removes its own temporary folder (PACKSHOW-22).
 *
 * The states file is { "gameId": "<id>", "states": [ { "label": "<words>", "state": { ... } } ] }.
 * `--maps` is the folder of the built maps of that game (what `local-assets/<gameId>` holds on a player's PC).
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE =
    'usage: node tools/pack-show.mjs --plugin <dist/id> --states <file> --maps <folder> --tabs <map,inventory,missions,reference> --spoilers <found|left|all> --out <folder> [--data <new folder>]\nthe sheets are made from the player’s game files: keep --out outside any repo, or where git ignores it';
/* as long as the app takes to draw a tab's pack once its state is here: a developer's tool waits, it doesn't poll for it */
const SETTLE_MS = 1500;
const PAGE_MS = 90_000;

/* a place with its links followed, or undefined when there is no such place (PACKSHOW-07) */
function realpathOrUndefined(place) {
    try {
        return fs.realpathSync(place);
    } catch (err) {
        if (err.code === 'ENOENT')
            return undefined; /* Recovered: not made yet, so its nearest folder that is decides. */
        throw err;
    }
}

const fail = problems => {
    for (const problem of problems) console.error(`pack-show: ${problem}`);
    process.exitCode = 1;
};

/* what is missing before anything starts: the built bundle and app, the plugin, the maps, the game */
function readyProblems({ options, gameId }) {
    const problems = [];
    for (const [what, file] of [
        ['the daemon bundle dist/mabel-demo.mjs', path.join(ROOT, 'dist/mabel-demo.mjs')],
        ['the web app packages/web/dist', path.join(ROOT, 'packages/web/dist')],
    ])
        if (!fs.existsSync(file)) problems.push(`${what} is not built: run yarn build`);
    if (!fs.existsSync(options.maps)) problems.push(`the maps folder ${options.maps} is not there`);
    problems.push(
        ...linkProblems('--maps', options.maps),
        ...linkProblems('--plugin', options.plugin),
    );
    const manifestFile = path.join(options.plugin, 'manifest.json');
    if (!fs.existsSync(manifestFile))
        return [...problems, `${options.plugin} has no manifest.json: it is not a built plugin`];
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (!(manifest.games ?? []).some(game => game.id === gameId))
        problems.push(`the plugin ${manifest.id} has no game ${gameId}`);
    return problems;
}

/* the first page a fresh Mabel is opened by becomes its main screen (PAIRING-59): one page asks first, alone */
async function claimMainScreen(browser, url) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/api/pairing/claim')),
        page.goto(url),
    ]);
    await context.close();
}

/* one picture per asked tab of the game as it stands in the daemon, in a new page at `screen`'s size */
async function picturesOf(browser, { url, gameId, level, tabs, screen }) {
    const context = await browser.newContext({ viewport: SCREENS[screen] });
    await seedSpoilers(context, spoilerPrefs([gameId], level));
    try {
        const page = await context.newPage();
        await page.goto(url, { timeout: PAGE_MS });
        await page.waitForFunction(id => localStorage.getItem('mabel.lastGameId') === id, gameId, {
            timeout: PAGE_MS,
        });
        const offered = await panelTabs(page);
        const pictures = [];
        for (const tab of tabs) {
            if (!offered.includes(PANEL_LABEL[tab])) {
                pictures.push({ kind: 'note', text: `no ${tab} tab in this pack` });
                continue;
            }
            await openPanel(page, PANEL_LABEL[tab]);
            await page.waitForTimeout(SETTLE_MS);
            const png = await page.screenshot();
            pictures.push({
                kind: 'picture',
                url: `data:image/png;base64,${png.toString('base64')}`,
            });
        }
        return pictures;
    } finally {
        await context.close();
    }
}

async function writeSheets(browser, { sheets, pictures, out }) {
    const written = [];
    for (const sheet of sheets) {
        const page = await browser.newPage({
            viewport: { width: sheet.width, height: sheet.height },
        });
        await page.setContent(sheetHtml(sheet, pictures.get(sheet.screen)));
        const file = path.join(out, sheet.file);
        await page.screenshot({ path: file });
        await page.close();
        written.push(file);
    }
    return written;
}

/* Safari's engine, as on the devices; `--engine chromium` where Playwright has no WebKit (macOS 13) */
/* launched with none of Playwright's own signal handlers: it would end the process before ours has stopped the daemon */
const OWN_SIGNALS = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };
const withoutOwnSignals = engine => ({
    launch: options => engine.launch({ ...options, ...OWN_SIGNALS }),
    connect: (...asked) => engine.connect(...asked),
});
const launchEngine = name =>
    name === 'chromium'
        ? withoutOwnSignals(chromium).launch()
        : launchWebkit(withoutOwnSignals(webkit));

async function show({ options, gameId, states, home, signals }) {
    const port = await portPicker()();
    const assets = path.join(home, 'local-assets');
    const manifest = JSON.parse(
        fs.readFileSync(path.join(options.plugin, 'manifest.json'), 'utf8'),
    );
    /* a copy with the build record of this plugin beside it: the player's folder is never written (PACKSHOW-18, 19) */
    stageMaps({ maps: options.maps, assetsDir: assets, gameId, manifest });
    const demo = await startOpenDaemon({
        root: ROOT,
        plugin: manifest.id,
        port,
        pluginDir: options.plugin,
        localAssetsDir: assets,
        homeDir: home,
        refuseLinks: true,
        onStarting: stop => signals.add(stop),
    });
    console.log(`pack-show: the daemon is up on port ${port}`);
    let browser;
    try {
        browser = await launchEngine(options.engine);
        signals.add(() => browser.close());
        await claimMainScreen(browser, demo.url);
        console.log('pack-show: the browser is open');
        const sheets = sheetPlan({
            gameId,
            level: options.level,
            tabs: options.tabs,
            labels: states.map(state => state.label),
        });
        const pictures = new Map(sheets.map(sheet => [sheet.screen, []]));
        for (const state of states) {
            await demo.play(gameId, state.frame);
            for (const sheet of sheets) {
                const taken = await picturesOf(browser, {
                    url: demo.url,
                    gameId,
                    level: options.level,
                    tabs: options.tabs,
                    screen: sheet.screen,
                });
                pictures.get(sheet.screen).push(...taken);
            }
            console.log(`pack-show: ${state.label}: pictures taken`);
        }
        fs.mkdirSync(options.out, { recursive: true });
        for (const file of await writeSheets(browser, { sheets, pictures, out: options.out }))
            console.log(`pack-show: wrote ${file}`);
        const problems = await demo.problems();
        for (const problem of problems)
            console.log(`pack-show: Mabel listed a problem: ${problem.text}`);
    } finally {
        /* the daemon is stopped whether or not the browser ever started */
        await browser?.close();
        await demo.stop();
    }
}

/* what git says about where the sheets go: the sheets' paths are asked of it, from the nearest folder that is there */
const gitProblemOf = ({ options, gameId, states }) =>
    outGitProblem({
        out: options.out,
        files: sheetPlan({
            gameId,
            level: options.level,
            tabs: options.tabs,
            labels: states.map(state => state.label),
        }).map(sheet => path.join(options.out, sheet.file)),
        run: (args, cwd) => {
            const done = spawnSync('git', args, { cwd, encoding: 'utf8' });
            return { status: done.status, stdout: done.stdout ?? '' };
        },
        exists: fs.existsSync,
    });

async function main() {
    const asked = parseArgs(process.argv.slice(2));
    if (asked.kind === 'bad') {
        fail([...asked.problems, USAGE]);
        return;
    }
    const options = absoluteOptions(asked.options, process.cwd());
    const listed = parseStatesFile(fs.readFileSync(options.states, 'utf8'));
    if (listed.kind === 'bad') {
        fail(listed.problems.map(problem => `${options.states}: ${problem}`));
        return;
    }
    const { gameId, states } = listed;
    const problems = readyProblems({ options, gameId });
    problems.push(
        ...folderProblems({
            options,
            home: os.homedir(),
            env: process.env,
            platform: process.platform,
            realpath: realpathOrUndefined,
            entriesOf: dir => (fs.existsSync(dir) ? fs.readdirSync(dir) : undefined),
        }),
    );
    const outProblem = gitProblemOf({ options, gameId, states });
    if (outProblem !== undefined) problems.push(`--out: ${outProblem}`);
    if (problems.length > 0) {
        fail(problems);
        return;
    }
    const signals = stopOnSignals();
    const own = makeHome({ data: options.data, signals });
    try {
        await show({ options, gameId, states, home: own.home, signals });
    } finally {
        own.release();
        signals.remove();
    }
}

main().catch(err => {
    /* Reported: printed here, and the command ends with exit code 1. */
    console.error(`pack-show: ${err.message}`);
    process.exitCode = 1;
});
