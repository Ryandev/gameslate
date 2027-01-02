/*
 * The site's front page (docs/specs/site.md), the page the maintainer approved (#428, 2026-12-28), a
 * screen a section: the opening, the app's tabs, the games, read-only by design, the install, and
 * Quick answers with the footer. It is plain HTML that reads whole with no script; site.js, systems.js
 * and play.js add the snapping, the game windows, the list by system and the demo in place. Where its words differ from the
 * approved ones, the spec's "Words changed" table says which and why.
 */
import { getPopup } from './get.mjs';
import { icon } from './icons.mjs';
import { NEEDS_NEXT, gamePath, scene } from './game-page.mjs';
import { TAB_PICTURES } from './tab-pictures.mjs';
import { readOn, siteGames, windowsReads } from './games.mjs';
import {
    DEMO_PATH,
    DISCORD_URL,
    FAQ_PATH,
    ISSUES_URL,
    LINUX_BY_HAND_URL,
    NAME,
    PLUGIN_GUIDE_URL,
    PRINCIPLES_URL,
    RELEASES_URL,
    REPORT_URL,
    REPO_URL,
    WARNING_PATH,
    esc,
    pageShell,
    siteFooter,
    siteHeader,
    to,
} from './shell.mjs';

/** What the demo downloads, in whole MB, as the loading line counts it (SITE-25): the page check
 * holds it to the files' real sizes. */
export const DEMO_MB = 31;

const opening = () => `<div class="screen first">
${siteHeader('')}
<section class="w hero" aria-labelledby="top"><h1 id="top">Finally finish that game</h1>
<p class="soft">Your missing game guide. See where to go and what you’ve missed, without spoilers, as you play along.</p>
<div class="hold" data-name="${esc(NAME)}"><div class="zoom"><div class="stage">
<div class="left"><div class="tv"><div class="scrn"><video src="assets/both.mp4" poster="assets/both.jpg" muted loop playsinline preload="none" aria-label="A game being played"></video><div class="ov" data-ov="game"><p role="status"></p><i aria-hidden="true"></i></div></div></div><div class="stand" aria-hidden="true"></div></div>
<div class="right"><div class="tab"><div class="abar" aria-hidden="true">${['map', 'items', 'missions', 'manual', 'chat'].map(i => `<span>${icon(i)}</span>`).join('')}</div><div class="scrn"><canvas width="580" height="464" role="img" aria-label="The same moment on the ${esc(NAME)} map"></canvas><div class="ov" data-ov="app"><p role="status"></p><i aria-hidden="true"></i></div></div></div><p class="cap">${esc(NAME)} on your second screen</p></div>
</div>
<div class="pctl" data-on="game"><p class="k kg"><span><kbd>WASD</kbd>or arrows to move</span><span><kbd>Space</kbd>to fire</span><span><kbd>E</kbd>to open doors</span></p><p class="k km"><span><kbd>Drag</kbd>to move the map</span><span><kbd>Scroll</kbd>to zoom</span><span>Click the game to play on</span></p><button type="button" class="btn" data-exit>Exit the game</button></div>
<div class="legal"><p>You’re playing <a ${to('https://freedoom.github.io/')} target="_blank">Freedoom</a>, a free Doom-style shooter. Contains violence. It runs in your browser, and nothing leaves this page.</p><p>Freedoom: <a href="${DEMO_PATH}licences/COPYING-freedoom.txt" target="_blank">licence</a>, <a href="${DEMO_PATH}licences/freedoom-CREDITS.txt" target="_blank">credits</a>. Engine: <a ${to('https://github.com/cloudflare/doom-wasm')} target="_blank">Chocolate Doom for the web</a>, <a href="${DEMO_PATH}licences/GPL-2.0.txt" target="_blank">GPL-2 licence</a>, <a href="${DEMO_PATH}licences/SOURCE-OFFER.txt" target="_blank">source code</a>. <a href="${DEMO_PATH}" target="_blank">Other notices</a>. Not made or endorsed by the makers of Doom.</p></div>
</div></div>
<div class="go"><button type="button" class="btn only-wide" data-play aria-describedby="demo-is" hidden>${icon('play')}Try it<span aria-hidden="true">*</span></button><a class="btn only-small" href="${DEMO_PATH}" data-testid="try-demo" aria-describedby="demo-is"><span class="mouse">Try it<span aria-hidden="true">*</span></span><span class="touch">Watch the demo</span></a><a class="btn line" href="#install">Install, free</a></div>
<p class="touch soft">The demo uses about ${DEMO_MB} MB of data. To play it yourself, open this page on a computer.</p>
<p class="easy mouse" id="demo-is"><span aria-hidden="true">*</span>A real game, live in your browser. No install, no sign-up, ~${DEMO_MB} MB.</p></section>
</div>`;

const tabPicture = (id, missing) => {
    const { alt, credit, tablet, phone } = TAB_PICTURES[id];
    if (missing.some(f => f === tablet || f === phone))
        return `<figure><div class="scr"><p class="none">${esc(alt)}</p></div></figure>`;
    const img = `<img src="pictures/${tablet}" alt="${esc(alt)}" loading="lazy">`;
    const shown = phone
        ? `<picture><source media="(max-width: 760px)" srcset="pictures/${phone}">${img}</picture>`
        : img;
    return `<figure><div class="scr">${shown}</div><figcaption>${esc(credit)}</figcaption></figure>`;
};

/** The app's tabs and two more things it does, in the page's words (SITE-07). `label` is the
 * site's: the app calls Items "Inventory" and the Manual "Ref" (the maintainer, 2026-12-26). */
export const TABS = [
    {
        id: 'map',
        label: 'Map',
        title: 'Know where you are',
        text: 'The map moves when you do. Tilt it into 3D, follow yourself close up, or stand back and see the whole level.',
    },
    {
        id: 'items',
        label: 'Items',
        title: 'See what you’re carrying',
        text: 'Weapons, keys, health and ammo, kept up to date without pausing the game.',
    },
    {
        id: 'missions',
        label: 'Missions',
        title: 'Find what’s left',
        text: 'Goals and collectibles tick themselves off. Tap one to see it on the map.',
    },
    {
        id: 'manual',
        label: 'Manual',
        title: 'The manual, back in your hands',
        text: 'Items, enemies, songs and the story so far. Pages fill in as you play, so they don’t give the game away.',
    },
    {
        id: 'chat',
        label: 'Chat',
        title: 'Ask for a nudge',
        text: 'Optional, and off until you add your own AI key. Choose how much each hint gives away.',
    },
    {
        id: 'guide',
        label: 'Your guide',
        title: 'Your guide, one tap from the map',
        text: `Give your favourite walkthrough its own tab inside ${NAME}. Flick between map and guide without leaving the app or picking up another device. Works with any site that allows it.`,
    },
    {
        id: 'plugins',
        label: 'Plugins',
        title: 'Don’t wait for us',
        text: `Any game can be added. Each one is a plugin, so there’s no waiting for a new version of ${NAME}. Use one somebody has shared, or build your own.`,
        drawn: () =>
            `<figure><div class="scr"><div class="ref code"><b>Bring a plugin</b><div class="add"><span>Paste a plugin’s link</span><em>Add plugin</em></div><b>Build a plugin</b><pre>${esc(PLUGIN_COMMAND)}</pre></div></div><figcaption class="about"><p>You teach it to read the game. ${esc(NAME)} brings the map, items and missions screens. <a ${to(PLUGIN_GUIDE_URL)}>Developer guide</a></p><p>Every plugin runs boxed in, and can only read.</p></figcaption></figure>`,
    },
];
/** The one command that starts a plugin, as the sdk's README has it. */
export const PLUGIN_COMMAND =
    'yarn dlx -p @mabelguide/sdk mabel-plugin init mabelguide-mygame --id mygame --name "My Game"';

const tabs = missing =>
    `<section class="screen tour" id="tabs" aria-label="What each tab does"><div class="w"><nav class="tabbar" aria-label="Tabs">${TABS.map((t, i) => `<a href="#tab-${t.id}"${i === 0 ? ' aria-current="true"' : ''}>${icon(t.id)}${esc(t.label)}</a>`).join('')}</nav></div>
<div class="track" tabindex="0" aria-label="Tabs, swipe to browse">${TABS.map(t => `<article id="tab-${t.id}" data-tab="${esc(t.label)}"><div class="txt"><h2>${esc(t.title)}</h2><p class="soft">${esc(t.text)}</p></div>${t.drawn ? t.drawn() : tabPicture(t.id, missing)}</article>`).join('')}</div></section>`;

const starsText = n => `${n} out of 5 stars`;
const stars = n =>
    `<span class="stars" role="img" aria-label="${starsText(n)}"><i class="s${n * 10}"></i></span>`;

/* the systems by the names the list's script asks for, Windows first as on the buttons */
const systemsOf = e => (e.windows === 'Missing' ? ['linux'] : ['windows', 'linux']);

/* the icons are one picture to a screen reader, which says the words they stand for (SITE-48) */
const gameRow = e =>
    `<li data-on="${systemsOf(e).join(' ')}"><a href="${gamePath(e)}" data-game="${esc(e.slug)}"><div><span>${esc(e.title)}</span><small role="img" aria-label="${esc(readOn(e))}">${systemsOf(
        e,
    )
        .map(s => icon(s, 'os'))
        .join(
            '',
        )}</small>${e.needsNext === 'all' ? `<em class="next">${esc(NEEDS_NEXT)}</em>` : ''}</div>${stars(e.stars)}</a></li>`;

/* hidden until systems.js can act on a press (SITE-49) */
const PICK = `<div class="pick" role="group" aria-label="Which games" hidden><button type="button" data-system="" aria-pressed="true">All</button><button type="button" data-system="windows" aria-pressed="false">${icon('windows', 'os')}Windows</button><button type="button" data-system="linux" aria-pressed="false">${icon('linux', 'os')}Linux</button></div>`;

const games = ({
    systems,
    count,
}) => `<section class="screen w games" id="games" aria-labelledby="games-t"><div class="gl"><h2 id="games-t" aria-label="${count} games supported"><span id="count" aria-hidden="true">${count}</span><span aria-hidden="true"> games supported</span></h2><p class="soft how">Stars show how much of ${esc(NAME)} each game supports, not how good the game is. Tap a game to see what you get in every tab.</p>${PICK}</div>
<div class="gr"><div class="sys" tabindex="-1">${systems
    .map(
        (s, i) =>
            `<details${i === 0 ? ' open' : ''}><summary><span class="num">${s.entries.length}</span><span class="sn">${esc(s.system)}</span><span class="chev" aria-hidden="true"></span></summary><ul>${s.entries.map(gameRow).join('')}</ul></details>`,
    )
    .join('')}</div>
<div class="vote"><div><h3>Don’t see your game?</h3><p class="soft">Vote for it, or add it to the list. Votes help us choose what comes next.</p></div><a class="btn" ${to(DISCORD_URL)}>Vote on Discord</a></div></div></section>`;

/** Read-only by design: a principle of PRINCIPLES.md each (1 to 6), and no more than it says. */
export const SAFE_POINTS = [
    [
        'looks',
        'Only looks at your game',
        'It reads while you play. It’s built not to change your game or your saves.',
    ],
    [
        'asks',
        'Asks before it reads',
        'You see what it wants to read, and you decide. You can change your mind later.',
    ],
    [
        'home',
        'Stays in your home',
        'No account, no tracking. Only Chat, if you turn it on, sends anything about your game.',
    ],
    [
        'closed',
        'Closed until you open it',
        'Only your PC can see it until you connect a phone. A device you haven’t added sees nothing of your game.',
    ],
    [
        'boxed',
        'Plugins are boxed in',
        'Each game’s plugin runs in a sandbox, with no network and no way to start programs.',
    ],
    [
        'copy',
        'Your own copy, your own maps',
        'No game files come with it. The maps are drawn on your PC from the game you own.',
    ],
];

const safe = () =>
    `<section class="screen promise" id="safe" aria-labelledby="safe-t"><div class="w"><h2 id="safe-t">Read-only by design</h2><p class="lead">Made to look, not touch. And the code is open, so anyone can check how.</p><ul>${SAFE_POINTS.map(([i, t, d]) => `<li>${icon(i)}<strong>${esc(t)}</strong>${esc(d)}</li>`).join('')}</ul><p class="more"><a ${to(PRINCIPLES_URL)}>Read our principles</a><a ${to(REPO_URL)}>Read the code</a></p></div></section>`;

const INSTALL_SCENE = {
    game: { src: 'assets/game.jpg', alt: 'A game on the PC’s monitor' },
    tablet: { src: 'shots/map-tablet.jpg', alt: `${NAME}’s Map on a tablet` },
    phone: { src: 'shots/items.jpg', alt: `${NAME}’s Items on a phone` },
};

/** The three steps, with the names the app gives its buttons (SITE-14). */
const install =
    () => `<section class="screen need" id="install" aria-labelledby="install-t"><div class="w"><h2 id="install-t">Three steps and you’re playing</h2><p class="soft">No second computer needed. ${esc(NAME)} is just a web page: your phone, tablet or spare monitor can show it, or all of them at once.</p>
<div class="pic">${scene('', INSTALL_SCENE).replaceAll('<img ', '<img loading="lazy" ')}</div>
<ol><li><strong>Install</strong>Free, on your gaming PC.<span class="dl"><a class="btn" id="get" ${to(RELEASES_URL)}>${icon('install')}Get ${esc(NAME)}</a></span><small>For Linux and Windows. Windows is in testing.</small></li><li><strong>Scan</strong>${esc(NAME)} opens on your PC when it’s installed. Press <b>Connect a phone or tablet</b> there, and scan the code with your phone. Then press <b>Add a device</b>, and type its eight digits on the phone.</li><li><strong>Play</strong>Start your game. ${esc(NAME)} asks to read it, then to build its maps. Allow both, and the map follows you.<small>On Linux, <a href="${FAQ_PATH}#start">start it through ${esc(NAME)}</a>.</small></li></ol></div></section>`;

const table = (caption, small, rows, cls) =>
    `<table${cls ? ` class="${cls}"` : ''}><caption>${caption}<small>${small}</small></caption><tbody>${rows.join('')}</tbody></table>`;
const ask = (q, a) => `<tr><th scope="row">${q}</th><td>${a}</td></tr>`;
const ANSWER = {
    yes: 'Yes',
    part: 'Testing',
    not: 'Not tested',
    soon: 'Coming soon',
    no: 'No',
};
const works = (what, small, answer, more) =>
    `<tr><th scope="row">${what}${small ? `<small>${small}</small>` : ''}</th><td><span class="ans ${answer === 'not' ? 'part' : answer}">${ANSWER[answer]}</span></td><td>${more}</td></tr>`;

/** The browsers it is for (BROWSER-08); the app's own check turns away only one that can't work. */
export const BROWSERS =
    'Chrome, Edge or Safari, updated in the past two years. Firefox may work, but we haven’t tested it.';

const FIX = {
    id: 'fix',
    label: 'Fix a problem',
    tables: [
        table(
            'The game',
            'On the device you play on.',
            [
                ask(
                    'My game doesn’t show up',
                    `Look for it in the <a href="#games">games list</a>. If it’s there, close the game. Open ${esc(NAME)} first, then start the game again. On Linux there’s <a ${to(LINUX_BY_HAND_URL)}>one more step</a>.`,
                ),
                ask(
                    'The map is empty',
                    `Tap the cog at the top. Tap <b>Supported games</b>, then your game, then <b>Build</b> or <b>Review files</b>. ${esc(NAME)} then makes the map from your copy of the game.`,
                ),
                ask(
                    'Building the map is slow',
                    'It can take a few minutes, and longer while you’re playing. You can use everything else while you wait.',
                ),
            ],
            'ask',
        ),
        table(
            'The second screen',
            'On your phone, tablet or other device.',
            [
                ask(
                    'It won’t connect',
                    'Both devices must be on the same Wi-Fi. A PC plugged into the same router is fine. Turn off any VPN, then scan the code again.',
                ),
                ask(
                    'It says it isn’t safe',
                    `This is normal the first time you open ${esc(NAME)}. <a href="${WARNING_PATH}">See why, and what to press</a>.`,
                ),
                ask(
                    'The screen keeps turning off',
                    'Tap the cog at the top, then turn on <b>Keep the screen awake</b>.',
                ),
            ],
            'ask',
        ),
    ],
};
const KNOW = {
    id: 'know',
    label: 'Good to know',
    tables: [
        table(
            'Before you start',
            'What it costs and what you need.',
            [
                ask('Is it free?', 'Yes. It’s free, and anyone can read its code.'),
                ask(
                    'Does it come with games?',
                    'No, and no game files are included. You need your own copy. The maps and pictures are made on your own device, from your own files.',
                ),
                ask(
                    'Do I need to install an app?',
                    `Only on the device you play on. Your second screen opens ${esc(NAME)} in its browser.`,
                ),
                ask('Which browser do I need?', BROWSERS),
            ],
            'ask',
        ),
        table(
            'While you play',
            'What it shows, and what it leaves alone.',
            [
                ask(
                    'Will it spoil the story?',
                    'No. People and places you haven’t reached stay hidden. If you want to see more, you can change it in Settings.',
                ),
                ask(
                    'Will it change my game or my save?',
                    `No. ${esc(NAME)} only looks. It never writes to your game, its files or your saves.`,
                ),
                ask(
                    'How many screens can I use?',
                    'As many as you have. Connect each one the same way, and they all follow the same game.',
                ),
            ],
            'ask',
        ),
    ],
};
const worksTab = windows => ({
    id: 'works',
    label: 'Does it work with…?',
    tables: [
        table('The game', `The device you play on. ${esc(NAME)} is installed here.`, [
            works(
                'Linux',
                'We play on ChimeraOS, built on Arch',
                'yes',
                'Every game on the list. Not on Ubuntu or Mint yet.',
            ),
            works('Windows', 'Windows 10 and Windows 11', 'part', `${esc(windows)} so far.`),
            works('Steam Deck', '', 'not', 'It runs Linux, so it may work.'),
            works(
                'Android',
                'including AYN Thor and Retroid Pocket',
                'soon',
                `The game on one screen, the map on the other. <a ${to(`${ISSUES_URL}/848`)}>See how it’s going</a>.`,
            ),
            works(
                'macOS',
                'including MacBook, iMac and Mac mini',
                'no',
                `Apple stops one app from reading another, and that’s how ${esc(NAME)} follows your game. A Mac can still be your second screen.`,
            ),
        ]),
        table(
            'The second screen',
            'Any browser updated in the past two years. Nothing to install.',
            [
                works('Android', 'with Chrome', 'yes', 'Phones, tablets and handhelds.'),
                works('iPhone and iPad', 'with Safari', 'yes', 'Four short steps the first time.'),
                works(
                    'Windows, Mac or Linux',
                    'with Chrome or Edge',
                    'yes',
                    'Another computer, or a spare monitor on your gaming PC.',
                ),
                works('Any of these', 'with Firefox', 'not', 'It may work.'),
                works(
                    'TVs and consoles',
                    'with their own browser',
                    'not',
                    'Many have an old browser, so it may not work.',
                ),
            ],
        ),
    ],
});
const helpTabs = windows => [FIX, KNOW, worksTab(windows)];

const help = windows => {
    const list = helpTabs(windows);
    return `<section class="helps" id="help" aria-labelledby="help-t"><div class="w"><div class="top"><h2 id="help-t">Quick answers</h2><a class="btn line" href="${FAQ_PATH}">Read the FAQ</a></div>
<div class="htabs" aria-label="Help" hidden>${list.map(t => `<button type="button" id="tab-${t.id}" aria-controls="${t.id}">${esc(t.label)}</button>`).join('')}</div>
<div class="panels">${list.map(t => `<div id="${t.id}"><h3 class="ptitle">${esc(t.label)}</h3><div class="works">${t.tables.join('')}</div></div>`).join('')}</div>
<div class="talk"><p><strong>Still stuck?</strong> Ask on our Discord, or come and talk about the game you’re playing.</p><span><a class="btn" ${to(DISCORD_URL)}>Join the Discord</a><a class="btn line" ${to(REPORT_URL)}>Report a problem</a></span></div></div></section>`;
};

const furniture = () =>
    `<button type="button" class="ud up" aria-label="Previous section" hidden>${icon('up')}</button><button type="button" class="ud dn" aria-label="Next section" hidden>${icon('down')}</button>
<dialog aria-labelledby="game-title"><div class="x"><button type="button" aria-label="Close">×</button></div><div class="into"></div></dialog>`;

/** The page. `readsEmulators`: whether the app reads emulators' games on Windows (windows-reads.mjs). */
/** The front page. `missingPictures` are the tab pictures the build hasn't got (tab-pictures.mjs). */
export function renderSitePage(support, { readsEmulators }, missingPictures = []) {
    const listed = siteGames(support, { readsEmulators });
    return pageShell({
        up: '',
        title: `${NAME}: a second screen for the game you’re playing`,
        description:
            'Know where to go and what you’ve missed, live on your phone, tablet or any second screen while you play on your PC.',
        scripts: ['site.js', 'get.js', 'systems.js', 'play.js'],
        bodyClass: 'front',
        body: `<main id="main">
${opening()}
${tabs(missingPictures)}
${games(listed)}
${safe()}
${install()}
<div class="screen last">${help(windowsReads(support, { readsEmulators }))}
${siteFooter('')}</div>
</main>
${furniture()}
${getPopup(support.release)}`,
    });
}
