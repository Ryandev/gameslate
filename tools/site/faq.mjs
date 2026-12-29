/*
 * The site's questions, at `faq/` (docs/specs/site.md, SITE-32 to 35 and SITE-11, 13, 14, 15, 17,
 * 21): a player's question each, closed until opened, with a short answer. An answer names any
 * exception it has in a few words and links the page that says it in full (docs/safety.md, the README,
 * PRINCIPLES.md), so a fact is kept exact in one place. The `sources` comments say what an answer rests on.
 */
import { inWords, siteGames, windowsPcGames } from './games.mjs';
import {
    AI_URL,
    DISCORD_URL,
    FAQ_PATH,
    LINUX_BY_HAND_URL,
    NAME,
    PRINCIPLES_URL,
    RELEASES_URL,
    REPORT_URL,
    REPO_URL,
    SAFETY_URL,
    WARNING_PATH,
    WINDOWS_URL,
    esc,
    textPage,
    to,
} from './shell.mjs';

/** Every label the site's text pages quote from the app, as the app writes it (a test finds each in
 * its source). */
export const APP_WORDS = [
    'Connect a phone or tablet',
    'Add a device',
    'Allow',
    'Build maps',
    'Not now',
    'Supported games',
    'Updates',
    'Plugins',
    'Report a problem',
    'Open on GitHub (sends this text to GitHub)',
    'Ask AI',
];
/** The labels an answer quotes from the Windows installer and from Windows itself. */
export const INSTALLER_WORDS = ['Install', 'Advanced install', 'More info', 'Run anyway'];

const n = esc(NAME);
const link = (href, label) => `<a ${to(href)}>${label}</a>`;
const p = (...sentences) => `<p>${sentences.join(' ')}</p>`;
const ol = (...items) => `<ol>${items.map(i => `<li>${i}</li>`).join('')}</ol>`;
const ul = (...items) => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;

/* sources: README.md "Install", deploy/windows/GameSlate.iss (WelcomeLabel2), README-tester.md,
 * deploy/linux/install.sh, install-release.sh (the entry in Steam: STEAMENTRY-07) */
const install = release => ({
    id: 'install',
    q: 'How do I install it?',
    steps: true,
    a: `${p('Install it on the PC you play on. Your phone or tablet needs no app.')}
<h4 id="windows">Windows (in testing)</h4>${ol(
        `Download the Setup program from the ${link(RELEASES_URL, 'latest release')} and run it.`,
        'Windows may warn you, because the installer isn’t signed yet. Press <b>More info</b>, then <b>Run anyway</b>.',
        `Press <b>Install</b>. To choose which games it adds, press <b>Advanced install</b> instead.`,
    )}
<h4 id="linux">Linux</h4>${ol(
        `Run this line in a terminal: <code>curl -fsSL https://raw.githubusercontent.com/Ryandev/gameslate/${esc(release)}/deploy/linux/install.sh | sh</code>`,
        `If you have Steam, it may ask to add ${n} there. That’s up to you.`,
    )}
${p(link(LINUX_BY_HAND_URL, 'Install on Linux by hand'))}`,
});

/* sources: ConnectCard.tsx (FIRSTRUN-01), PairingSection.tsx, README-tester.md (the firewall) */
const connect = () => ({
    id: 'connect',
    q: 'How do I connect my phone or tablet?',
    steps: true,
    a: `${p('Scan two codes with it. It must be on the same network as your PC.')}
${ol(
    `On the PC, open ${n} in your browser: <code>http://localhost:4310</code>`,
    'Press <b>Connect a phone or tablet</b>, and scan the code. If Windows asks about your network, allow it.',
    `Your phone shows a warning the first time. That’s normal: ${link(`../${WARNING_PATH}`, 'see what to press')}.`,
    'On the PC, press <b>Add a device</b>, and scan that code too.',
)}`,
});

/* sources: install-linux-manual.md step 5, README-tester.md ("Your disc", "Playing"), SETTINGS-107 */
const start = () => ({
    id: 'start',
    q: 'How do I start a game with it?',
    steps: true,
    a: `${p(`On Windows, start it as you always do. On Linux, start it through ${n}.`)}
${ul(
    'Linux, a PC game in Steam: open the game’s Properties and set its launch options to <code>~/.local/bin/gameslate run -- %command%</code>',
    `Linux, a console game: it takes a few more steps. ${link(LINUX_BY_HAND_URL, 'See steps 3 and 5 here')}.`,
    'Windows, a PlayStation game: keep your disc files in <code>Games\\PSX</code>, in your user folder.',
)}
${p(`If ${n} asks to read the game, press <b>Allow</b>.`)}`,
});

/* sources: FIRSTRUN-10, 12, MAP-51, 86 (the player's place first, slowly while the game is read) */
const maps = () => ({
    id: 'maps',
    q: 'Why does it ask to build maps?',
    a: `${p('Because it draws them on your PC, from your own copy of the game. It asks first, and shows which files it will read.')}
${p('Press <b>Build maps</b> and keep playing. The place you’re in comes first. It can take minutes, and longer while you play.')}
${p('Pressed <b>Not now</b>? Open Settings, then <b>Supported games</b>, and pick your game.')}`,
});

/* sources: the support data (SITE-10) */
const games = ({ count, systems }) => ({
    id: 'games',
    q: 'Which games work?',
    a: `${p(`${count} so far, for ${esc(inWords(systems.map(s => s.system)))}. ${link('../#games', 'See the list')}.`)}
${p('Tap a game there to see what you get, and which version you need. Other versions may not work.')}
${p(`Yours isn’t there? ${link(DISCORD_URL, 'Vote for it on Discord')}.`)}`,
});

/* sources: README.md "Install" (Windows), windows-games.md, windows-memory.md; the PC games and
 * their versions are the support data's (SITE-11), and the emulators' only while the app reads them */
function windows(support, { readsEmulators }) {
    const ports = windowsPcGames(support).map(g => `${esc(g.name)} ${inWords(g.versions)}`);
    const list = [
        ...(readsEmulators
            ? [
                  'PlayStation games, in RetroArch or DuckStation. We’ve only tried Castlevania: Symphony of the Night.',
              ]
            : []),
        ...ports.map(port => `${port}, the official download.`),
    ];
    return {
        id: 'on-windows',
        q: 'Does it work on Windows?',
        a: `${p('Yes, but it’s in testing, and it reads fewer games there than on Linux.')}
${ul(...list)}
${p('The other PC games and consoles need Linux for now.')}
${p(link(WINDOWS_URL, 'More about Windows'))}`,
    };
}

/* sources: #193 (nobody has tried one), linux-install.md (SteamOS's desktop mode is what it is written for) */
const deck = () => ({
    id: 'steam-deck',
    q: 'Does it work on a Steam Deck?',
    a: `${p('We don’t know yet. We haven’t tried it on a real one.')}
${p(`It runs Linux, so it may work. If you try it, install ${n} in Desktop Mode, and ${link(DISCORD_URL, 'tell us how it goes')}.`)}`,
});

const copy = () => ({
    id: 'own-copy',
    q: 'Do I need my own copy of the game?',
    a: `${p(`Yes. ${n} doesn’t come with any games, and can’t get one for you.`)}
${p('No game files are included either. The maps and pictures are made on your PC, from your copy.')}`,
});

/* sources: game-notes.mjs, README.md "Install" ("It doesn't check mods") */
const mods = () => ({
    id: 'mods',
    q: 'Can I use mods or a randomizer?',
    a: `${p('Randomizers aren’t supported, and we haven’t tested most mods. A modded game may show wrong things, or not be read at all.')}
${p('Texture packs do work in Ship of Harkinian and 2 Ship 2 Harkinian.')}
${p(`Some games have notes on this at the end of ${link('../#games', 'their page')}.`)}`,
});

/* sources: PRINCIPLES.md 1, 2 and 14, docs/which-games.md, tests/drive-not-in-player-build.test.ts */
const safe = () => ({
    id: 'safe',
    q: 'Is it safe, and can I get banned?',
    a: `${p('It only looks at your game. It’s built not to change the game or your saves.')}
${p('Anti-cheat is what gets players banned, and we make no plugins for games that have it. That’s our rule, not a check in the app, so take care with other people’s plugins.')}
${p('Our test tool can change a running game, but it isn’t in what you install.')}
${p(`${link(PRINCIPLES_URL, 'What we hold to')} · ${link(SAFETY_URL.reads, 'What it reads')}`)}`,
});

/* sources: docs/safety.md, which holds the whole list, and PRINCIPLES.md 4 */
const sends = () => ({
    id: 'data',
    q: 'Does it send anything about me?',
    a: `${p('No, unless you use Chat or send us a problem report.')}
${ul(
    'Chat sends your question and progress to the AI you chose, and a note if you press <b>Ask AI</b> on it.',
    'A problem report goes only when you send it, and you can read it first.',
)}
${p('It also downloads plugins, updates and a few other files. Each download shows the other end your internet address.')}
${p(`${link(SAFETY_URL.fetches, 'Every download, listed')} · ${link(SAFETY_URL.leaves, 'What else can leave')}`)}`,
});

/* sources: PRINCIPLES.md 4, README.md "Licence", CHAT-03 (the player's own key) */
const cost = () => ({
    id: 'cost',
    q: 'Do I need an account, and does it cost anything?',
    a: `${p(`No account, and it’s free. ${link(REPO_URL, 'Its code is open')}, so anyone can read it.`)}
${p('Chat is optional, and the one part that can cost money. It uses your own key for an AI service, and that service may charge you.')}`,
});

/* sources: UPDATES-08, 09, 21, install.sh (the signature is checked before the download is opened),
 * SETTINGS-95 (a plugin's Update button) */
const updates = () => ({
    id: 'updates',
    q: 'How does it update?',
    a: `${p('On Windows it can update itself, if you turn that on. On Linux, run the install line again.')}
${ul(
    'Windows: open Settings, then <b>Updates</b>. If a new version won’t start, the old one comes back.',
    'Games: look for an update button in Settings, then <b>Plugins</b>.',
)}
${p(`Both ways, ${n} checks that the new version is really ours. ${link(SAFETY_URL.updates, 'How it checks')}`)}`,
});

/* sources: the README's "How AI is used here", which holds the whole statement and its figures.
 * SITE-36's tests hold each check below to what the repository runs or records. */
const ai = () => ({
    id: 'ai',
    checks: true,
    q: 'Was it made with AI?',
    a: `${p('Yes, most of it. The code is written with Claude Code, an AI assistant from Anthropic.')}
${p('The maintainer, Ryan Powell, directs the work, is responsible for it and approves each release.')}
${p('What we do to get it right:')}
${ul(
    'More than 10,000 automatic tests run on every change.',
    'Strict code rules are checked on every change.',
    'The code we use from others is checked every night for known security problems and licences.',
    'Every night we feed it broken files, to see that it copes.',
    'Separate AI reviewers read risky changes, and have audited the app for security.',
    'Where to look in a game’s memory is checked against the game, never guessed.',
)}
${p('Nobody outside the project has audited it, and it can still have mistakes. Chat is an AI too, and can be wrong.')}
${p(link(AI_URL, 'How AI is used, in full'))}`,
});

/* sources: REPORTS-01, .github/ISSUE_TEMPLATE/bug_report.yml */
const mistake = () => ({
    id: 'mistake',
    q: 'I found a mistake, where do I say so?',
    a: `${p(`${link(REPORT_URL, 'Report it on GitHub')}, or ${link(DISCORD_URL, 'tell us on Discord')}.`)}
${p(`Say which game and version you play, what ${n} showed, and what the game showed.`)}
${p(`If ${n} itself went wrong, open Settings, then <b>Report a problem</b>. It writes the report for you to read first. Reports on GitHub are public.`)}`,
});

/** The questions, in groups, as the page has them. */
export function faqGroups(support, app) {
    const listed = siteGames(support, app);
    return [
        {
            title: 'Getting started',
            questions: [install(support.release), connect(), start(), maps()],
        },
        {
            title: 'Games',
            questions: [games(listed), windows(support, app), deck(), copy(), mods()],
        },
        { title: 'Safety', questions: [safe(), sends(), cost(), updates()] },
        { title: 'About', questions: [ai(), mistake()] },
    ];
}

/* The id is on the answer, inside: a browser that follows a link into a closed <details> opens it
 * by itself, and faq.js does it for one that doesn't (SITE-34). */
const question = ({ id, q, a }) =>
    `<details><summary><h3>${esc(q)}</h3><span class="chev" aria-hidden="true"></span></summary><div class="answer" id="${id}">${a}</div></details>`;

/** The page. */
export function renderFaqPage(support, app) {
    return textPage({
        up: '../',
        title: `FAQ · ${NAME}`,
        description: `Short answers about ${NAME}: how to install it, which games work, and whether it’s safe.`,
        scripts: ['faq.js'],
        main: `<h1>FAQ</h1>
<p class="lead">Tap a question to see its answer.</p>
<div class="faq">${faqGroups(support, app)
            .map(g => `<h2>${esc(g.title)}</h2>${g.questions.map(question).join('')}`)
            .join('')}</div>`,
    });
}

/** Where a link to one question goes, from the site's root. */
export const faqLink = id => `${FAQ_PATH}#${id}`;
