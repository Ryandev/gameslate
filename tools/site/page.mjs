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

/** A picture's size in CSS pixels: the app's in the demo at a phone's width. */
const SHOT_WIDTH = 352;
const SHOT_HEIGHT = 760;
/* the Chat picture stops above the panel's foot, where the demo says its chat is off */
const CHAT_HEIGHT = 490;
/* Missions' rows end about two thirds down, Inventory's keys about nine tenths: the empty page
 * under the one and the ammunition cut by the frame under the other are left out */
const MISSIONS_HEIGHT = 640;
const INVENTORY_HEIGHT = 690;
const FOLLOW = { title: 'Follow player position', reads: /^Follow$/, active: true };
const NOT_FOLLOWING = { ...FOLLOW, active: false };
const FLAT = { title: 'Tilt 3D geometry', reads: /^Tilt$/, active: false };
const DRAWN = { title: 'Switch between the drawn map and the outline', reads: /^Drawn$/ };

/**
 * The pictures of the app (tools/site-shots.mjs takes them from the built demo, in this order).
 * `toggles` are Map toolbar buttons the tool presses, in order, before the picture (each by its
 * title, as packages/web/src/map/MapChrome.tsx has it) and again after, in reverse; the picture is
 * taken only once each button `reads` so (and is `active`, where given). `checks` are buttons it
 * only reads, the same way, without pressing them. Tilt and Follow are
 * pictured with Follow on, close in; Outline as the whole level, to set beside the Drawn one. `quotes` are words the page says of the
 * tab, which the tool finds on it before the picture; `packQuotes` are words it finds in the
 * labels of the pack's chips the demo recorded (Chat's suggested questions, which the demo, with its chat off,
 * doesn't show). `above` crops the picture to above an element of the panel, which must start
 * below its `height`.
 */
export const SHOTS = [
    {
        id: 'map',
        panel: 'map',
        file: 'map.png',
        alt: 'The GameSlate app on a phone, showing the drawn map of Freedoom’s first level with the player’s marker and the pins around it',
        caption: 'The Map, Drawn: Freedoom’s first level as its own files draw it.',
        checks: [DRAWN, NOT_FOLLOWING, FLAT],
    },
    {
        id: 'outline',
        panel: 'map',
        file: 'outline.png',
        alt: 'The Map of Freedoom’s first level as an outline: a clean plan of its rooms, with its pins',
        toggles: [{ ...DRAWN, reads: /^Outline$/ }],
        checks: [NOT_FOLLOWING, FLAT],
    },
    {
        id: 'tilt',
        panel: 'map',
        file: 'tilt.png',
        alt: 'The Map of Freedoom’s first level tilted into 3D, close in on the player, its walls, stairs and ledges standing up, the pins on them',
        toggles: [FOLLOW, { title: 'Tilt 3D geometry', reads: /^\d+°$/, active: true }],
        checks: [DRAWN],
    },
    {
        id: 'follow',
        panel: 'map',
        file: 'follow.png',
        alt: 'The Map of Freedoom’s first level with Follow on: close in on the player’s marker, the doors, switches and items around it named',
        toggles: [FOLLOW],
        checks: [DRAWN, FLAT],
    },
    {
        id: 'inventory',
        panel: 'inventory',
        file: 'items.png',
        alt: 'The GameSlate app’s Inventory page for Freedoom: health, the level’s kills, items and secrets, and the weapons and keys',
        caption: 'Weapons and keys, greyed until you pick them up.',
        height: INVENTORY_HEIGHT,
    },
    {
        id: 'missions',
        panel: 'missions',
        file: 'missions.png',
        alt: 'The GameSlate app’s Missions page for Freedoom’s first level: get the Blue Passcard, reach the exit, and find each of the four secrets',
        caption: 'The keys, the exit and each secret, in one list.',
        quotes: [
            'Find secret 1 of 4, about 8 m north-west of the Strength Symbiote',
            'Reach the exit',
            'On Map',
            'Ask Guide',
        ],
        height: MISSIONS_HEIGHT,
    },
    {
        id: 'chat',
        panel: 'chat',
        file: 'chat.png',
        alt: 'The GameSlate app’s Chat page for Freedoom’s first level: the hint style, Subtle, Guided or Direct, and what you can ask about',
        caption: 'How much the answers give away is yours to pick.',
        quotes: ['Subtle', 'Guided', 'Direct'],
        packQuotes: ['Where is the blue key?', 'How do I reach the exit?'],
        above: '.chat-footer',
        height: CHAT_HEIGHT,
    },
];

const shotById = id => {
    const s = SHOTS.find(x => x.id === id);
    if (!s) throw new Error(`no picture "${id}" in SHOTS`);
    return s;
};

/**
 * The app's tabs, in its order and by its names (packages/web/src/panels/ShellChrome.tsx's
 * TAB_LABEL), each a section of the page. Sources: docs/specs/map.md (MAP-28: Drawn and Outline;
 * Tilt and Follow, MapChrome.tsx), items.md, missions.md, quest.md (Ref: sections, entries,
 * enemies met), chat.md and packages/web/src/ai/ai-settings.ts (the providers); the Doom plugin
 * (gameslate-idtech1 0.10.0) for Missions' level rows and Chat's questions. Doom's plugin has no
 * Ref pages, so Ref is told as other games have it, with no picture and nothing said of Doom.
 */
export const TABS = [
    {
        id: 'map',
        tab: 'Map',
        title: 'A map that follows you',
        text: 'Where you are, which way you face, and the pins around you: keys, doors, exits, secrets. Drawn on your PC from your own copy of the game, with your own notes on it.',
        tools: [
            {
                id: 'tilt',
                title: 'Tilt',
                text: 'Lean the map back into 3D and see the level’s heights, stairs and ledges; the button then shows its angle. Drag two fingers up or down to lean it further, and twist them to turn it. In games whose plugin builds the level in 3D, as Doom’s does.',
            },
            {
                id: 'outline',
                title: 'Drawn or Outline',
                text: 'Drawn shows the level as your own copy of the game draws it, as at the top of this page. Outline shows a clean plan of its rooms. One tap switches.',
            },
            {
                id: 'follow',
                title: 'Follow',
                text: 'Keeps you in the middle as you move, close enough to read the names of the doors, switches and items around you.',
            },
        ],
    },
    {
        id: 'inventory',
        tab: 'Inventory',
        title: 'What you carry, as the game has it',
        text: 'Each game’s own things, counted live. In Doom: your health, your weapons, the keys you hold, your ammunition, and this level’s kills, items and secrets.',
        shot: 'inventory',
    },
    {
        id: 'missions',
        tab: 'Missions',
        title: 'What is left to do here',
        text: 'Objectives and side quests, ticked off as the game records them. In Doom each level’s list is worked out on your PC from the level itself: the keys and the doors they open, the exit, and every secret with where to look, as in “Find secret 1 of 4, about 8 m north-west of the Strength Symbiote”. On Map shows it on the Map; Ask Guide asks Chat.',
        shot: 'missions',
    },
    {
        id: 'reference',
        tab: 'Ref',
        title: 'The game’s quick reference',
        text: 'Where a game’s plugin has them, its reference pages: sections you open and close, each entry with where to get it, what it needs and what it gives, and in some games a list of the enemies you have met, with what hurts them and what they drop. They fill in as you play, as far as your spoiler level allows.',
    },
    {
        id: 'chat',
        tab: 'Chat',
        title: 'A hint chat with your own key',
        text: 'Ask about a room, a key or a puzzle. It knows your progress, is kept from what your spoiler level hides, and can mark a route on your Map. Pick how much it gives away: Subtle, Guided or Direct. For Doom its plugin suggests questions such as “Where is the blue key?” and “How do I reach the exit?”. It asks Claude, OpenAI, Gemini, OpenRouter or a model on your own machine, straight from your device, with a key kept on that device.',
        shot: 'chat',
    },
];

/**
 * The rest of what GameSlate does, each card a feature that ships. Sources: guides.md
 * (GUIDES-11..18, the tab), spoilers.md, network-access.md, pairing.md.
 */
export const FEATURES = [
    {
        id: 'guide',
        title: 'Your own guide in a tab',
        text: 'Save the web guide you like for a game with the + in the bar, and it opens as a tab of its own on every screen.',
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

const img = s =>
    `<div class="phone"><img src="shots/${esc(s.file)}" alt="${esc(s.alt)}" width="${SHOT_WIDTH}" height="${s.height ?? SHOT_HEIGHT}" loading="lazy"></div>`;

const shot = s =>
    `<figure class="shot">${img(s)}<figcaption>${esc(s.caption)}</figcaption></figure>`;

/* a Map tool: its picture, its name as the toolbar has it, and what it does */
const tool = t =>
    `<figure class="shot tool" data-tool="${esc(t.id)}">${img(shotById(t.id))}<figcaption><h3>${esc(t.title)}</h3>\n<p>${esc(t.text)}</p></figcaption></figure>`;

const tabHead = t =>
    `<p class="kicker">${esc(t.tab)}</p>\n<h2 id="${esc(t.id)}-title">${esc(t.title)}</h2>\n<p class="intro">${esc(t.text)}</p>`;

/* a tab's section: the Map with its tools; the others beside their picture, Ref with none */
const tabSection = (t, i) => {
    const attrs = `id="${esc(t.id)}" class="wrap tab" data-tab="${esc(t.tab)}" aria-labelledby="${esc(t.id)}-title"`;
    if (t.tools) {
        return `<section ${attrs}>${tabHead(t)}<div class="tools">${t.tools.map(tool).join('')}</div></section>`;
    }
    /* the pictures alternate sides, counting only the tabs that have one */
    const side = TABS.slice(0, i).filter(x => x.shot).length % 2 === 0 ? '' : ' flip';
    const picture = t.shot ? shot(shotById(t.shot)) : '';
    return `<section ${attrs}><div class="split${side}${picture ? '' : ' no-shot'}">${picture}<div>${tabHead(t)}</div></div></section>`;
};

/** The first `:root` block of the app's stylesheet: its stock theme's variables. */
export function stockThemeBlock(css) {
    const block = /:root\s*\{[^}]*\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[0];
    if (!block) throw new Error('the app stylesheet has no :root block');
    return block;
}

/** The page. */
export function renderSitePage() {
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
${shot(shotById('map'))}
</div>
<div id="features">
${TABS.map(tabSection).join('\n')}
</div>
<section id="more" class="wrap" aria-labelledby="more-title">
<h2 id="more-title">Around the tabs</h2>
<ul class="cards">${FEATURES.map(card).join('')}</ul>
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
