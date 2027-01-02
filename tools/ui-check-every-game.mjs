import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { builtManifests } from './demo-consents.mjs';
import { startOpenDaemon } from './demo-open-daemon.mjs';
import { watchPage } from './demo-page-errors.mjs';
import { reach } from './demo-reach.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { INSTALLED, LOCK } from './demo-stamp.mjs';
import { forEachSubtab, openPanel, PANEL_LABEL, panelTabs } from './ui-check-nav.mjs';

/*
 * `yarn ui:demo` over every game of the plugins a run is for (#1552, DEMO-83, DEMO-84): each is opened in
 * the app, in both engines, and every tab and sub-tab of it pressed. Why: a run over a plugin of 21 games
 * passed 10,429 checks and had opened none of them (2027-01-02). The state is a made-up one of a game just
 * begun, so this says that a game's pages open and draw, not that they are right while it is played.
 */
export const OPEN_ENV = 'MABEL_DEMO_OPEN';
/* longer than the pack takes to be drawn once it is here */
const STILL_MS = 300;
/* as long as a tab has to open (ui-check-nav.mjs): a loaded machine runs a browser slowly */
const PAGE_MS = 90_000;
/* the views follow each state, several a second, and every tab was pressed before this wait */
const VIEWS_MS = 5_000;
const POLL_MS = 100;
const FOLD_ROUNDS = 20;
const PHONE = { width: 390, height: 844 };
const GIVEN_UP = /ERR_ABORTED|cancell?ed/i;
/** A part's share: seven games and their daemon's start stay under a minute or so. */
const GAMES_PER_PART = 7;

const pinsIn = text => new Map(JSON.parse(text).plugins.map(pin => [pin.id, pin.sha256]));

/* the lock to count changes from: main's, or, on the PC, whose copy of a run has no origin/main, the
 * commit the run is made from. GitHub's runs have main: one without it would open nothing and pass */
function lockBefore(root, { git, env }) {
    for (const base of env.GITHUB_ACTIONS === 'true' ? ['origin/main'] : ['origin/main', 'HEAD']) {
        try {
            return { base, pins: pinsIn(git(['show', `${base}:${LOCK}`])) };
        } catch {
            /* Recovered: no such commit here, so the next one is asked; with neither, it throws below */
        }
    }
    throw new Error(`${LOCK} can't be read at origin/main, nor at HEAD off GitHub, in ${root}`);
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
    const { base, pins } = lockBefore(root, { git, env });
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

/* opens all that is folded on the page shown, what opening one brings out included, and says which stayed
 * closed and which have nothing under them; pressed in the page, as one game's reference can hold a hundred
 * and each press from here waits on the browser */
export const openEveryFold = async rounds => {
    const HEAD = '.ref-acc-head, .ctl-card > summary';
    const isOpen = head =>
        head.matches('summary')
            ? head.parentElement.open
            : head.getAttribute('aria-expanded') === 'true';
    const shown = () => [...document.querySelectorAll(HEAD)].filter(head => head.checkVisibility());
    const nameOf = head => (head.textContent ?? '').trim();
    for (let round = 0; round < rounds; round++) {
        const closed = shown().filter(head => !isOpen(head));
        if (closed.length === 0) break;
        for (const head of closed) head.click();
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    const isBare = head =>
        [...head.parentElement.children].every(
            part =>
                part === head ||
                ((part.textContent ?? '').trim() === '' &&
                    !part.matches('img, svg, canvas') &&
                    part.querySelector('img, svg, canvas') === null),
        );
    const heads = shown();
    return {
        closed: heads.filter(head => !isOpen(head)).map(nameOf),
        bare: heads.filter(head => isOpen(head) && isBare(head)).map(nameOf),
    };
};

/** The tabs `pack` offers, as the web app's `packOffersPanel` decides: those the bar must have, and a Ref that
 * waits on the state (each section has a `when`), which it may. Chat comes with an AI set up, which no demo has. */
export function offeredTabs(pack) {
    const sections = pack.catalogue.reference ?? [];
    const hasRef = sections.some(section => section.when === undefined);
    const must = ['map', 'inventory', 'missions', 'reference'].filter(
        id => (id !== 'map' || pack.panels?.map !== false) && (id !== 'reference' || hasRef),
    );
    return {
        must: must.map(id => PANEL_LABEL[id]),
        may: !hasRef && sections.length > 0 ? [PANEL_LABEL.reference] : [],
    };
}

/** What is wrong with the `tabs` a game has beside those it offers; '' when nothing is. */
export function tabsProblem(tabs, { must, may }) {
    const missing = must.filter(tab => !tabs.includes(tab));
    const extra = tabs.filter(tab => ![...must, ...may].includes(tab));
    return [
        missing.length > 0 ? `has no ${missing.join(', ')}, which its pack offers` : '',
        extra.length > 0 ? `has ${extra.join(', ')}, which its pack doesn't offer` : '',
    ]
        .filter(text => text !== '')
        .join('; ');
}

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

/* `isSo()` within `limitMs`, looked at every POLL_MS */
async function within(limitMs, isSo) {
    const deadline = performance.now() + limitMs;
    while (!isSo()) {
        if (performance.now() >= deadline) return false;
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
    return true;
}

/* what `page` is sent and asks for, from before its first load: what went wrong, the requests with no answer
 * yet, and whether `game`'s views came */
async function listenTo(page, game) {
    const errors = await watchPage(page);
    const waiting = new Set();
    const heard = { hasViews: false };
    page.on('request', request => waiting.add(request));
    page.on('requestfinished', request => waiting.delete(request));
    page.on('requestfailed', request => {
        waiting.delete(request);
        const why = request.failure()?.errorText ?? 'no answer';
        /* one the page itself gave up: it has moved on */
        if (!GIVEN_UP.test(why)) errors.push(`${why} ${request.url()}`);
    });
    page.on('websocket', socket =>
        socket.on('framereceived', ({ payload }) => {
            const text = String(payload);
            if (!heard.hasViews && text.includes('pack:views')) {
                const message = JSON.parse(text);
                heard.hasViews = message.type === 'pack:views' && message.gameId === game;
            }
        }),
    );
    return { errors, waiting, heard };
}

/* looks at the tab shown: all its folds open, something under each, something on the page */
async function lookAtTab(page, { tab, where, expect }) {
    const { closed, bare } = await page.evaluate(openEveryFold, FOLD_ROUNDS);
    expect(where, closed.length === 0, `${tab}: would not open: ${closed.join(', ')}`);
    expect(where, bare.length === 0, `${tab}: nothing under ${bare.join(', ')}`);
    const { words, pictures } = await page.evaluate(readPage);
    expect(where, words !== '' || pictures > 0, `${tab} is empty`);
}

/** Opens `game`, which `demo` plays, in `browser` and presses all of it; resolves to the tabs it has and whether
 * its views came, or to undefined when it couldn't be opened. */
async function openGame(browser, { demo, game, where, expect }) {
    const context = await browser.newContext({ viewport: PHONE });
    await seedSpoilers(context, spoilerPrefs([game], 'all'));
    const page = await context.newPage();
    const { errors, waiting, heard } = await listenTo(page, game);
    try {
        const pack = page.waitForResponse(
            response => new URL(response.url()).pathname === `/api/packs/${game}`,
            { timeout: PAGE_MS },
        );
        await Promise.all([pack, page.goto(demo.url, { timeout: PAGE_MS })]);
        await page.waitForFunction(id => localStorage.getItem('mabel.lastGameId') === id, game, {
            timeout: PAGE_MS,
        });
        const tabs = await pressEveryTab(page, tab => lookAtTab(page, { tab, where, expect }));
        await within(VIEWS_MS, () => heard.hasViews);
        /* an answer still on its way may be a failure too */
        const isAnswered = await within(PAGE_MS, () => waiting.size === 0);
        const unanswered = [...waiting].map(request => request.url()).join(' | ');
        expect(where, isAnswered, `no answer to ${unanswered}`);
        expect(where, errors.length === 0, `page errors: ${[...new Set(errors)].join(' | ')}`);
        return { where, tabs, hasViews: heard.hasViews };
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

/** Of the problems Mabel lists, those not told yet: past a time budget, at what the made-up state lacks, and
 * the ones that fail `game`. */
export function faultsIn(game, problems, toldOf) {
    const found = problems.filter(({ id }) => !toldOf.has(id));
    for (const { id } of found) toldOf.add(id);
    const lacks = STATE_LACKS.get(game);
    const isLate = ({ kind }) => kind === 'over-time';
    const isLacking = ({ text }) => lacks !== undefined && text.endsWith(lacks);
    return {
        late: found.filter(isLate),
        lacking: found.filter(problem => !isLate(problem) && isLacking(problem)),
        faults: found.filter(problem => !isLate(problem) && !isLacking(problem)),
    };
}

const textsOf = problems => problems.map(({ text }) => text).join(' | ');

/* the pages of the two engines, which open a game at once over one daemon */
const pagesIn = browsers => ({
    claim: url => claimMainScreen(browsers[0][1], url),
    open: ({ demo, game, expect }) =>
        Promise.all(
            browsers.map(([engine, browser]) =>
                openGame(browser, { demo, game, where: `${game}, ${engine}`, expect }),
            ),
        ),
});

/* one look at a game over the daemon `at`: what was found, not told yet, as a game past its time is looked at
 * again and only that look counts */
async function lookAtGame({ demo, toldOf }, pages, game) {
    const found = [];
    const expect = (where, ok, text) => found.push([where, ok, text]);
    let pack;
    try {
        pack = await demo.play(game);
    } catch (err) {
        /* Reported: one game's pack that isn't there fails that game, and the next is still asked for */
        expect(game, false, `couldn't be opened: ${err.message}`);
        return { found, late: [], isOpened: false };
    }
    const seen = await pages.open({ demo, game, expect });
    const { late, lacking, faults } = faultsIn(game, await demo.problems(), toldOf);
    expect(game, faults.length === 0, `Mabel listed: ${textsOf(faults)}`);
    const offered = offeredTabs(pack);
    for (const { where, tabs, hasViews } of seen.filter(page => page !== undefined)) {
        const wrong = tabsProblem(tabs, offered);
        expect(where, wrong === '', wrong);
        /* said only when nothing above says why */
        const isExplained = [late, lacking, faults].some(problems => problems.length > 0);
        expect(where, hasViews || isExplained, "its pack's views never came");
    }
    const isOpened = seen.every(
        page => page !== undefined && (page.hasViews || lacking.length > 0),
    );
    const [first] = seen;
    const notes = lacking.length > 0 ? `; without its views: ${textsOf(lacking)}` : '';
    return { found, late, isOpened, line: `${game}: ${first?.tabs.join(', ')}${notes}` };
}

/* the games opened again, beside those opened (`every-game`): a green run names them too (DEMO-84) */
export const TWICE = 'every-game-twice';

/* a first look isn't judged, but a fault that comes and goes leaves its trace */
function sayFaultsIn(found) {
    for (const [where, ok, text] of found)
        if (!ok) console.log(`ui:demo: ${where}: found the first time: ${text}`);
}

/* Opens `games` one after another. Code past its time switches the whole plugin off for a while, so the next
 * games would be judged on pages it drew nothing for: that game is looked at again over a daemon of its own,
 * where a second time fails it, and the next ones never get a daemon whose plugin ran over. */
async function openInTurn(games, { plugin, fresh, pages, expect }) {
    let at;
    const stop = async () => {
        await at?.demo.stop();
        at = undefined;
    };
    const look = async game => lookAtGame((at ??= await fresh()), pages, game);
    try {
        for (const game of games) {
            let looked = await look(game);
            if (looked.late.length > 0) {
                console.log(
                    `ui:demo: ${game}: past its time, opened again by itself: ${textsOf(looked.late)}`,
                );
                sayFaultsIn(looked.found);
                reach(TWICE, `${plugin}/${game}`);
                await stop();
                looked = await look(game);
                expect(
                    game,
                    looked.late.length === 0,
                    `past its time twice, the second time by itself: ${textsOf(looked.late)}`,
                );
                if (looked.late.length > 0) await stop();
            }
            for (const [where, ok, text] of looked.found) expect(where, ok, text);
            if (!looked.isOpened || looked.late.length > 0) continue;
            console.log(`ui:demo: ${looked.line}`);
            reach('every-game', `${plugin}/${game}`);
        }
    } finally {
        await stop();
    }
}

/** The run's parts that open `plugins`' games, a few games each with a daemon of their own. A test gives
 * `startDaemon` and `pagesOf`, for a daemon and pages it can make without a build. */
export function gameParts(
    plugins,
    {
        root,
        launch,
        chromium,
        safari,
        nextPort,
        expect,
        startDaemon = startOpenDaemon,
        pagesOf = pagesIn,
        signals,
    },
) {
    return plugins.flatMap(({ id: plugin, games }) => {
        const ids = games.map(game => game.id);
        const shares = Math.ceil(ids.length / GAMES_PER_PART);
        return Array.from({ length: shares }, (_, share) => ({
            name:
                shares === 1 ? `${plugin}’s games` : `${plugin}’s games, ${share + 1} of ${shares}`,
            run: async () => {
                const mine = ids.slice(share * GAMES_PER_PART, (share + 1) * GAMES_PER_PART);
                const browser = await launch(chromium);
                const pages = pagesOf([
                    ['chrome', browser.raw],
                    ['webkit', safari],
                ]);
                const fresh = async () => {
                    /* a tool killed while this daemon is starting or up stops it and removes its folder (DEMO-86) */
                    let drop = () => {};
                    const demo = await startDaemon({
                        root,
                        plugin,
                        port: await nextPort(),
                        onStarting: (stop, force) => {
                            drop = signals?.add(stop, force) ?? drop;
                        },
                    });
                    const stopped = {
                        ...demo,
                        async stop() {
                            drop();
                            await demo.stop();
                        },
                    };
                    try {
                        await pages.claim(demo.url);
                    } catch (err) {
                        await stopped.stop();
                        throw err;
                    }
                    /* each problem of Mabel's list is told once, with the game it came in */
                    return { demo: stopped, toldOf: new Set() };
                };
                try {
                    await openInTurn(mine, { plugin, fresh, pages, expect });
                } finally {
                    await browser.close();
                }
            },
        }));
    });
}

/** What the run says of each plugin, its games in `reached` opened and those in `again` opened a second time, and
 * the failure of one none of whose games was opened. */
export function openedLines(plugins, reached, again) {
    const counts = plugins.map(({ id, version, games }) => ({
        name: `${id} ${version}`,
        of: games.length,
        opened: games.filter(game => reached.has(`${id}/${game.id}`)).length,
        twice: games.map(game => game.id).filter(game => again.has(`${id}/${game}`)),
    }));
    const twiceOf = twice =>
        twice.length === 0 ? '' : `, ${twice.length} twice: ${twice.join(', ')}`;
    return {
        lines: counts.map(
            ({ name, opened, of, twice }) =>
                `ui:demo: ${name}: ${opened} of ${of} games opened${twiceOf(twice)}`,
        ),
        failures: counts
            .filter(count => count.opened === 0)
            .map(count => `[${count.name}] none of its ${count.of} games was opened`),
    };
}
