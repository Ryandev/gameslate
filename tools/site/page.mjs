/*
 * The page that sells GameSlate, at the Pages site's root (docs/specs/site.md). Plain HTML and one
 * sheet, no script; every claim on it is something that ships (each one's source is named beside
 * it here, so a reviewer can check it). The live demo is in its own folder, `demo/`.
 */

export const DEMO_PATH = 'demo/';
export const REPO_URL = 'https://github.com/Ryandev/gameslate';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const INSTALL_URL = `${REPO_URL}#install`;
export const PLUGIN_DOCS_URL = `${REPO_URL}/blob/main/docs/plugin-architecture.md`;

/* DEMO-08's policy, for this document too: its own origin only, and no script at all */
export const SITE_CSP = [
    "default-src 'self'",
    "script-src 'none'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

/** The pictures of the app (tools/site-shots.mjs takes them from the built demo). */
export const SHOTS = [
    {
        panel: 'map',
        file: 'map.png',
        alt: 'The GameSlate app on a phone, showing the map of Freedoom’s first level with the player’s marker and the pins around it',
        caption: 'The Map, following the player through Freedoom’s first level.',
    },
    {
        panel: 'inventory',
        file: 'items.png',
        alt: 'The GameSlate app’s Inventory page for Freedoom: weapons, ammunition, keys and the level’s counts',
        caption: 'Inventory: what you carry, as the game has it.',
    },
];

/**
 * What GameSlate does, each card a feature that ships, in the app's own words (its tabs are Map,
 * Inventory, Missions, Ref and Chat). Sources: README.md ("What you get", "Install"),
 * docs/specs/map.md, items.md, missions.md, guides.md (GUIDES-11..18, the tab), quest.md, chat.md
 * and packages/web/src/ai-settings.ts (the providers), spoilers.md, network-access.md, pairing.md.
 */
export const FEATURES = [
    {
        id: 'map',
        title: 'A map that follows you',
        text: 'Where you are, which way you face, and the pins around you: chests, exits, collectibles. Drawn on your PC from your own copy of the game, with your own notes on it.',
    },
    {
        id: 'items',
        title: 'Inventory and Missions, live',
        text: 'What you carry, your counters, objectives and side quests, updated as you play.',
    },
    {
        id: 'guide',
        title: 'Your own guide in a tab',
        text: 'Save the web guide you like for a game with the + in the bar, and it opens as a tab of its own on every screen.',
    },
    {
        id: 'reference',
        title: 'Reference',
        text: 'The Ref tab: the game’s quick-reference pages, revealed as you progress.',
    },
    {
        id: 'chat',
        title: 'A hint chat with your own key',
        text: 'Ask Claude, OpenAI, Gemini, OpenRouter or a model on your own machine. It knows your progress, is kept from what your spoiler level hides, and goes straight from your device to the AI you chose, with a key kept on that device.',
    },
    {
        id: 'spoilers',
        title: 'Spoilers only when you want them',
        text: 'One setting per game: only what you have found, what is left without saying what, or everything. Tap Reveal on any one thing.',
    },
    {
        id: 'screens',
        title: 'Phones and tablets at home',
        text: 'Open it on any phone or tablet on your home network, over https, once you allow it. A tablet for the map and a phone for the chat, kept in step.',
    },
];

/** Sources: README.md (what the daemon fetches, plugins), guides.md (the check of a saved guide),
 * plugins.lock.json, updates.md (UPDATES-08: the updater is the Windows build's), windows.md,
 * windows-memory.md (PlayStation in RetroArch or DuckStation), windows-tray.md. macOS is not
 * supported and is not named. */
export const TRUST = [
    {
        id: 'private',
        title: 'Private unless you ask',
        text: 'GameSlate sends nothing about you or your games unless you use Chat, which sends your progress, your notes and your questions to the AI you chose. Otherwise it fetches only: the plugins you added, checking them for updates every hour; files a plugin pins by hash, when you build its maps; a guide site you save; and, on Windows with updates turned on, GameSlate’s own releases.',
    },
    {
        id: 'plugins',
        title: 'A plugin per game and console',
        text: 'Nintendo 64, PlayStation, GameCube and Dreamcast games in RetroArch, PlayStation 3 in RPCS3, Xbox 360 in Xenia, and PC ports: Doom and its family, Ship of Harkinian, Perfect Dark, TimeSplitters 2. Each plugin runs in a sandbox, reads only the game it declares, and never reaches the network.',
    },
    {
        id: 'updates',
        title: 'Signed updates',
        text: 'Every release is signed. On Windows, GameSlate can update itself once you turn it on in Settings: it installs only a build whose signature checks out, and goes back if the new one does not start.',
    },
    {
        id: 'platforms',
        title: 'Windows and Linux',
        text: 'Linux gaming PCs run every plugin (it is made on ChimeraOS). Windows is newer: GameSlate sits in the tray and reads PlayStation games in RetroArch or DuckStation so far.',
    },
];

const esc = s =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const card = f =>
    `<li class="card" data-feature="${esc(f.id)}"><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></li>`;

const shot = (s, width, height) =>
    `<figure class="shot"><div class="phone"><img src="shots/${esc(s.file)}" alt="${esc(s.alt)}" width="${width}" height="${height}" loading="lazy"></div><figcaption>${esc(s.caption)}</figcaption></figure>`;

/** The first `:root` block of the app's stylesheet: its stock theme's variables. */
export function stockThemeBlock(css) {
    const block = /:root\s*\{[^}]*\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[0];
    if (!block) throw new Error('the app stylesheet has no :root block');
    return block;
}

/** The page. Pictures are 352 by 760 CSS pixels, the app's size in the demo at a phone's width. */
export function renderSitePage() {
    const [hero, ...rest] = SHOTS;
    return `<!doctype html>
<html lang="en">
<head>
<meta http-equiv="Content-Security-Policy" content="${SITE_CSP}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#121311">
<title>GameSlate: a second screen for the game you are playing</title>
<meta name="description" content="GameSlate reads the game on your PC and shows its map, your items and what is left to do on your phone or tablet.">
<link rel="icon" type="image/svg+xml" href="icon.svg">
<link rel="stylesheet" href="fonts/fonts.css">
<link rel="stylesheet" href="site.css">
</head>
<body>
<a class="skip" href="#main">Skip to the page</a>
<header class="wrap bar">
<a class="brand" href="./"><img src="icon.svg" alt="" width="28" height="28">GameSlate</a>
<nav aria-label="On this page"><a class="optional" href="#features">Features</a><a class="optional" href="#get">Get it</a><a href="${REPO_URL}" rel="noopener noreferrer">Source</a></nav>
</header>
<main id="main">
<div class="wrap hero">
<div>
<p class="kicker">A second screen for PC games</p>
<h1>Your game’s map, items and missions, live on your phone</h1>
<p class="lede">GameSlate runs on your gaming PC, reads the game you are playing, and shows it on your phone or tablet: where you are, what you carry, what is left to do. Nothing about you leaves your home unless you use Chat.</p>
<p class="cta"><a class="btn" href="${DEMO_PATH}" data-testid="try-demo">Try the live demo</a><a class="btn btn-ghost" href="#get">Get GameSlate</a></p>
<p class="note">The demo runs Freedoom in your browser with the real app beside it. Nothing to install.</p>
</div>
${shot(hero, 352, 760)}
</div>
<section id="features" class="wrap" aria-labelledby="features-title">
<h2 id="features-title">What it shows you</h2>
<p class="intro">Everything updates as you play, on the tabs you would expect: Map, Inventory, Missions, Ref and Chat.</p>
<div class="split">${rest.map(s => shot(s, 352, 760)).join('')}<ul class="cards">${FEATURES.map(card).join('')}</ul></div>
</section>
<section id="trust" class="wrap" aria-labelledby="trust-title">
<h2 id="trust-title">Yours, on your own network</h2>
<p class="intro">GameSlate is free and open source (MIT). It is a service on your PC and a web page on your devices: no account, no cloud.</p>
<ul class="cards two">${TRUST.map(card).join('')}</ul>
</section>
<section id="get" class="wrap" aria-labelledby="get-title">
<h2 id="get-title">Get GameSlate</h2>
<p class="intro">Download the latest release for your PC, start it, and open the link it gives you on your phone.</p>
<div class="get">
<div class="card"><h3>Windows</h3><ol><li>Download <code>GameSlate-…-Setup.exe</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a> and run it.</li><li>GameSlate opens in your browser and waits in the tray.</li><li>In Settings → Share with another device, turn on “Let other devices on this network connect”, then open its link on your phone.</li></ol></div>
<div class="card"><h3>Linux</h3><ol><li>Download <code>gameslate-….tar.gz</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a> and follow the <a href="${INSTALL_URL}" rel="noopener noreferrer">install steps</a>.</li><li>Start it with <code>gameslate daemon</code>, or as a service at login.</li><li>Launch your games through GameSlate, so it can read them.</li></ol></div>
</div>
<p class="cta"><a class="btn" href="${DEMO_PATH}">Try the live demo first</a><a class="btn btn-ghost" href="${REPO_URL}" rel="noopener noreferrer">Read the source</a></p>
</section>
</main>
<footer class="wrap">
<p>GameSlate is MIT licensed. <a href="${REPO_URL}" rel="noopener noreferrer">Source on GitHub</a> · <a href="${RELEASES_URL}" rel="noopener noreferrer">Latest release</a> · <a href="${PLUGIN_DOCS_URL}" rel="noopener noreferrer">Write a plugin</a></p>
<p>The pictures show the app reading Freedoom (BSD): <a href="${DEMO_PATH}licences/COPYING-freedoom.txt">notice</a>, <a href="${DEMO_PATH}licences/freedoom-CREDITS.txt">credits</a>. This page loads nothing from anywhere else and keeps nothing about you.</p>
</footer>
</body>
</html>
`;
}
