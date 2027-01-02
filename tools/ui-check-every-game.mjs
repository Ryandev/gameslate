import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { builtManifests } from './demo-consents.mjs';
import { startOpenDaemon } from './demo-open-daemon.mjs';
import { watchPage } from './demo-page-errors.mjs';
import { reach } from './demo-reach.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { INSTALLED, LOCK } from './demo-stamp.mjs';
import { forEachSubtab, openPanel, panelTabs } from './ui-check-nav.mjs';

/*
 * `yarn ui:demo` over every game of the plugins a run is for (#1552, DEMO-82, DEMO-83): each is opened in
 * the app, in both engines, and every tab and sub-tab of it pressed. Why: a run over a plugin of 21 games
 * passed 10,429 checks and had opened none of them (2027-01-02). The state is a made-up one of a game just
 * begun, so this says that a game's pages open and draw, not that they are right while it is played.
 */
export const OPEN_ENV = 'MABEL_DEMO_OPEN';
/* longer than the pack takes to be drawn once it is here */
const STILL_MS = 300;
const PHONE = { width: 390, height: 844 };
const GIVEN_UP = /ERR_ABORTED|cancell?ed/i;
/** A part's share: seven games and their daemon's start stay under a minute or so. */
const GAMES_PER_PART = 7;

const pinsIn = text => new Map(JSON.parse(text).plugins.map(pin => [pin.id, pin.sha256]));

/* the lock to count changes from: main's, or, on the PC, whose copy of a run has no origin/main, the
 * commit the run is made from */
function lockBefore(root, git) {
    for (const base of ['origin/main', 'HEAD']) {
        try {
            return { base, pins: pinsIn(git(['show', `${base}:${LOCK}`])) };
        } catch {
            /* Recovered: no such commit here, so the next one is asked; with neither, it throws below */
        }
    }
    throw new Error(`${LOCK} can't be read at origin/main or HEAD in ${root}`);
}

/**
 * The plugins whose every game is opened, as their built manifests: the unreleased builds the run is over, or,
 * with none, the pins that changed; all of them with MABEL_DEMO_OPEN=all.
 */
export function pluginsToOpen(
    root,
    {
        env = process.env,
        git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }),
        say = console.log,
    } = {},
) {
    const manifests = builtManifests(path.join(root, 'dist/plugins'));
    const asked = env[OPEN_ENV];
    if (asked !== undefined && asked !== 'all')
        throw new Error(`${OPEN_ENV} is ${JSON.stringify(asked)}: only "all" is known`);
    if (asked === 'all') return manifests;
    const { local } = JSON.parse(fs.readFileSync(path.join(root, INSTALLED), 'utf8'));
    if (local.length > 0) return manifests.filter(({ id }) => local.includes(id));
    const { base, pins } = lockBefore(root, git);
    const now = pinsIn(fs.readFileSync(path.join(root, LOCK), 'utf8'));
    const changed = manifests.filter(({ id }) => now.has(id) && now.get(id) !== pins.get(id));
    if (changed.length === 0)
        say(`ui:demo: no pinned plugin changed since ${base}: no plugin's games opened one by one`);
    return changed;
}

/* what is on the page under the bar but for its title and its sub-tabs, which are there before it is */
export const readPage = () => {
    const main = document.querySelector('.fm-main');
    if (main === null) return { words: '', pictures: 0 };
    const drawn = main.cloneNode(true);
    for (const frame of drawn.querySelectorAll('.p-page-tools, .inv-subtabs, .ref-bar'))
        frame.remove();
    return {
        words: (drawn.textContent ?? '').trim(),
        pictures: drawn.querySelectorAll('img, svg, canvas').length,
    };
};

/* opens all that is folded on the page shown, what opening one brings out included; pressed in the page, as
 * one game's reference can hold a hundred and each press from here waits on the browser */
const openEveryFold = async () => {
    const CLOSED = '.ref-acc-head[aria-expanded="false"], .ctl-card:not([open]) > summary';
    for (let round = 0; round < 5; round++) {
        const closed = [...document.querySelectorAll(CLOSED)].filter(head =>
            head.checkVisibility(),
        );
        if (closed.length === 0) return;
        for (const head of closed) head.click();
        await new Promise(resolve => setTimeout(resolve, 50));
    }
};

/* the tabs once two looks in a row agree: until its pack is drawn, a game without a map still has a Map tab */
async function tabsOnceStill(page) {
    let tabs = await panelTabs(page);
    for (;;) {
        await page.waitForTimeout(STILL_MS);
        const again = await panelTabs(page);
        if (again.join() === tabs.join()) return tabs;
        tabs = again;
    }
}

/* every tab once, one that came late included: the pack and its notes arrive after the state (#1123) */
async function pressEveryTab(page, visit) {
    await tabsOnceStill(page);
    const pressed = [];
    for (;;) {
        const next = (await panelTabs(page)).find(tab => !pressed.includes(tab));
        if (next === undefined) return pressed;
        pressed.push(next);
        await openPanel(page, next);
        await forEachSubtab(page, name => visit(name === null ? next : `${next}, ${name}`));
    }
}

/** Opens `game`, which `demo` plays, in `browser` and presses all of it; resolves to the tabs it has. */
async function openGame(browser, { demo, game, where, expect }) {
    const context = await browser.newContext({ viewport: PHONE });
    await seedSpoilers(context, spoilerPrefs([game], 'all'));
    const page = await context.newPage();
    const errors = await watchPage(page);
    page.on('requestfailed', request => {
        const why = request.failure()?.errorText ?? 'no answer';
        /* one the page itself gave up: it has moved on */
        if (!GIVEN_UP.test(why)) errors.push(`${why} ${request.url()}`);
    });
    try {
        const pack = page.waitForResponse(
            response => new URL(response.url()).pathname === `/api/packs/${game}`,
        );
        await Promise.all([pack, page.goto(demo.url)]);
        await page.waitForFunction(id => localStorage.getItem('mabel.lastGameId') === id, game);
        const tabs = await pressEveryTab(page, async tab => {
            await page.evaluate(openEveryFold);
            const { words, pictures } = await page.evaluate(readPage);
            expect(where, words !== '' || pictures > 0, `${tab} is empty`);
        });
        expect(where, errors.length === 0, `page errors: ${[...new Set(errors)].join(' | ')}`);
        return tabs;
    } catch (err) {
        /* Reported: a game that can't be opened is a failure of its own, and the next is still opened */
        const said = errors.length === 0 ? '' : ` (page errors: ${errors.join(' | ')})`;
        expect(where, false, `couldn't be opened: ${err.message.split('\n')[0]}${said}`);
        return undefined;
    } finally {
        await context.close();
    }
}

/* the first page a fresh Mabel is opened by becomes its main screen (PAIRING-59), and of two that ask at once
 * one is refused: one page asks alone, before both engines open */
async function claimMainScreen(browser, url) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/api/pairing/claim')),
        page.goto(url),
    ]);
    await context.close();
}

/* what a game's code rightly throws at a state no game would send: its plugin names no value to give instead */
const STATE_LACKS = new Map([
    ['doom-64', 'no skill is not a Doom 64 skill'],
    ['mario-golf', 'no variant is not a Mario Golf mode'],
    ['mario-party', 'board event 0 has no name'],
    ['pokemon-puzzle-league', 'round is 2D or 3D, not undefined'],
]);

/** Of the problems Mabel lists, those not told yet: the ones that fail `game`, and the ones that say nothing of
 * it, past a time budget on a machine busy with the demo's other parts or at what the made-up state lacks. */
export function faultsIn(game, problems, toldOf) {
    const found = problems.filter(({ id }) => !toldOf.has(id));
    for (const { id } of found) toldOf.add(id);
    const lacks = STATE_LACKS.get(game);
    const isUnjudged = ({ kind, text }) =>
        kind === 'over-time' || (lacks !== undefined && text.endsWith(lacks));
    return {
        unjudged: found.filter(isUnjudged),
        faults: found.filter(problem => !isUnjudged(problem)),
    };
}

/* one game in every engine at once, over the one daemon; counted as opened when all of them had its tabs */
async function checkGame(browsers, { demo, plugin, game, toldOf, expect }) {
    try {
        await demo.play(game);
    } catch (err) {
        /* Reported: one game's pack that isn't there fails that game, and the next is still asked for */
        expect(game, false, `couldn't be opened: ${err.message}`);
        return;
    }
    const tabs = await Promise.all(
        browsers.map(([engine, browser]) =>
            openGame(browser, { demo, game, where: `${game}, ${engine}`, expect }),
        ),
    );
    const { unjudged, faults } = faultsIn(game, await demo.problems(), toldOf);
    for (const { text } of unjudged) console.log(`ui:demo: ${game}: not judged: ${text}`);
    expect(
        game,
        faults.length === 0,
        `Mabel listed: ${faults.map(({ text }) => text).join(' | ')}`,
    );
    if (tabs.includes(undefined)) return;
    const [first, ...others] = tabs.map(names => names.join(', '));
    for (const other of others)
        expect(
            game,
            other === first,
            `its tabs are ${first} in one engine and ${other} in the other`,
        );
    reach('every-game', `${plugin}/${game}`);
}

/** The run's parts that open `plugins`' games, a few games each with a daemon of their own. */
export function gameParts(plugins, { root, launch, chromium, safari, nextPort, expect }) {
    return plugins.flatMap(({ id: plugin, games }) => {
        const ids = games.map(game => game.id);
        const shares = Math.ceil(ids.length / GAMES_PER_PART);
        return Array.from({ length: shares }, (_, share) => ({
            name:
                shares === 1 ? `${plugin}’s games` : `${plugin}’s games, ${share + 1} of ${shares}`,
            run: async () => {
                const mine = ids.slice(share * GAMES_PER_PART, (share + 1) * GAMES_PER_PART);
                const browser = await launch(chromium);
                try {
                    const demo = await startOpenDaemon({ root, plugin, port: await nextPort() });
                    try {
                        const browsers = [
                            ['chrome', browser.raw],
                            ['webkit', safari],
                        ];
                        await claimMainScreen(browser.raw, demo.url);
                        /* each problem of Mabel's list is told once, with the game it came in */
                        const toldOf = new Set();
                        for (const game of mine)
                            await checkGame(browsers, { demo, plugin, game, toldOf, expect });
                    } finally {
                        await demo.stop();
                    }
                } finally {
                    await browser.close();
                }
            },
        }));
    });
}

/** What the run says of each plugin, and the failure of one none of whose games was opened. */
export function openedLines(plugins, reached) {
    const counts = plugins.map(({ id, version, games }) => ({
        name: `${id} ${version}`,
        of: games.length,
        opened: games.filter(game => reached.has(`${id}/${game.id}`)).length,
    }));
    return {
        lines: counts.map(c => `ui:demo: ${c.name}: ${c.opened} of ${c.of} games opened`),
        failures: counts
            .filter(c => c.opened === 0)
            .map(c => `[${c.name}] none of its ${c.of} games was opened`),
    };
}
