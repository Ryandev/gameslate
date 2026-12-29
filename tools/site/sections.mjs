/*
 * The site's `details/` page, a tap from the front page (docs/specs/site.md, SITE-11, 13, 14, 15, 17): how to
 * install, what happens the first time, what Windows reads, what GameSlate reads and sends, and how AI is
 * used here. Each sentence names what it rests on in the comment above it, for a reviewer. The labels
 * in quotes are the app's own (APP_WORDS, held by a test to packages/web/src).
 */
import { inWords, siteGames, windowsPcGames } from './games.mjs';
import {
    DEMO_PATH,
    LINUX_BY_HAND_URL,
    NAME,
    RELEASES_URL,
    REPO_URL,
    esc,
    textPage,
} from './shell.mjs';

/** Every label the page quotes from the app, as the app writes it (a test finds each in its source). */
export const APP_WORDS = [
    'Let other devices on this network connect',
    'Share with another device',
    'Show QR code',
    'Add a device',
    'Build maps',
    'Not now',
    'Supported games',
    'Review files',
    'Allow and build',
    `Launch a game through ${NAME} to start`,
    'Report a problem',
    'Open on GitHub (sends this text to GitHub)',
];

/** The page for Ship of Harkinian. */
export { SOH_PATH } from './shell.mjs';

/* sources: README.md "Install" (v2.4.2: the same as main's), deploy/windows/README-tester.md,
 * docs/specs/windows-installer.md, docs/specs/linux-install.md, deploy/linux/install.sh */
/** The install section (SITE-13). `release` is the tag the Linux line installs from. */
export function getSection(release) {
    return `<section id="get" aria-labelledby="get-title">
<h2 id="get-title">How do I install it?</h2>
<p class="soft">Download the latest release for your PC, start it, and open the link it gives you on your phone. On Linux one line in a terminal does the download and the start.</p>
<div class="get">
<div class="card" id="windows"><h3>Windows</h3><ol><li>Download <code>GameSlate-…-Setup.exe</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a> and run it. It is not signed yet, so Windows may say “Windows protected your PC”: choose “More info”, then “Run anyway”.</li><li>Choose Install. It asks nothing and needs no administrator password.</li><li>Leave “Run ${NAME} now” ticked and finish. ${NAME} opens in your browser and waits in the tray, by the clock.</li></ol></div>
<div class="card" id="linux"><h3>Linux</h3><ol><li>On a 64-bit Intel or AMD PC, run this in a terminal: <code>curl -fsSL https://raw.githubusercontent.com/Ryandev/gameslate/${esc(release)}/deploy/linux/install.sh | sh</code></li><li>It checks what it downloads before it uses it, never asks for your password, and starts ${NAME}.</li><li>Would you rather do each step yourself? Download <code>gameslate-….tar.gz</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a> and follow the <a href="${LINUX_BY_HAND_URL}" rel="noopener noreferrer">install steps</a>.</li></ol></div>
</div>
<p class="cta"><a class="btn" href="../${DEMO_PATH}">Try the demo first</a><a class="btn line" href="${REPO_URL}" rel="noopener noreferrer">Read the source</a></p>
</section>`;
}

/* sources: NetworkSwitch.tsx, SettingsSections.tsx ("Show QR code"), PairingSection.tsx,
 * BuildQuestion.tsx (FIRSTRUN-10, 12: the question and its buttons), MAP-51, 52, 80, 86 (the player's
 * place first, a map as it lands, slowly while the game is read), GamePage.tsx (the game's page), NoGameBanner.tsx, deploy/windows/README-tester.md (the disc, the
 * tray), the README's step 5 (the launch option is the consent), gaming-pc.md (the build's time) */
export const FIRST_STEPS = [
    {
        id: 'open',
        title: `Open ${NAME} on the PC`,
        text: 'On Windows it opens by itself. On Linux open http://localhost:4310/ in a browser on the PC. At first it answers only that PC.',
    },
    {
        id: 'phone',
        title: 'Connect your phone or tablet',
        text: `On the PC, open Settings (the cog), then “Share with another device”, and turn on “Let other devices on this network connect”. Choose “Show QR code” and scan it with your phone. The page walks you through installing ${NAME}’s certificate, so it can run over https. On Windows, answer the firewall’s question with Allow.`,
    },
    {
        id: 'pair',
        title: 'Add the phone',
        text: `A device sees nothing of ${NAME} until you add it. On the PC choose “Add a device”, then scan its code or type its short code.`,
    },
    {
        id: 'game',
        title: 'Start your game',
        text: `On Linux, start it through ${NAME}: for a PC game in Steam, set the game’s launch options to ~/.local/bin/gameslate run -- %command%. The first time, ${NAME} asks to read it: press Allow. Until a game runs, the app says “Launch a game through ${NAME} to start”. A console game started from Steam uses a wrapper shortcut instead, named for the system (n64-gameslate, ps1-gameslate, ngc-gameslate, dreamcast-gameslate, and ps3-gameslate and xbox360-gameslate for PS3 and Xbox 360); the install steps list them all. On Windows, start RetroArch (PCSX-ReARMed) or DuckStation with your disc, kept in a Games\\PSX or ROMs\\psx folder in your user folder, which ${NAME} looks in by itself, or start Ship of Harkinian or 2 Ship 2 Harkinian as you always do, and press Allow the first time ${NAME} asks to read it.`,
    },
    {
        id: 'build',
        title: 'Build the maps',
        text: `The maps are drawn on your PC from your own copy of the game. The first time ${NAME} reads a game whose maps it can build, it asks, and lists the files it would read: choose “Build maps”, on the PC or on a device you added, and play on. They are built slowly while you play, starting with the place you are in, and each shows as soon as it is built. If you chose “Not now”, build them from the game’s own page: in Settings open “Supported games”, choose the game, then “Review files” and “Allow and build”. A big game takes minutes: Ocarina of Time, with a texture pack, took about eleven on the maintainer’s PC, and it takes longer while you play. Later builds redo only what changed.`,
    },
    {
        id: 'play',
        title: 'Play',
        text: 'The Map follows you, and Inventory and Missions fill in as the game records them. What you do in the game stays on your network, unless you set up Chat.',
    },
];

/** The first-session section (SITE-14). */
export function firstSection() {
    const items = FIRST_STEPS.map(
        s => `<li data-step="${esc(s.id)}"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`,
    ).join('');
    return `<section id="first" aria-labelledby="first-title">
<h2 id="first-title">What happens the first time</h2>
<p class="soft">After the install, in order.</p>
<ol class="steps">${items}</ol>
</section>`;
}

/* sources, one per line below: packages/sources/src/os/linux/proc-memory.ts (/proc/<pid>/mem opened
 * 'r'), os/windows/windows-memory.ts (READ_ACCESS), WINMEM-02, README.md "Install" step 5 and the
 * list of what the daemon fetches, daemon install/update-timers.ts (hourly on Linux, none in the Windows build: UPDATES-17), updates/updater.ts
 * (daily), guides/frame-check.ts and guides/icon/icon-fetch.ts, docs/specs/reports.md, the Windows
 * tester's README ("Each check tells GitHub this laptop's internet address") */
export const SAFETY = [
    {
        id: 'reads',
        title: 'It only reads the game you play',
        text: `On Linux ${NAME} opens the game’s memory for reading only. On Windows it asks Windows for the right to read and look at the program, and for no other. It reads only a game you started through ${NAME} on Linux, and on Windows only RetroArch and DuckStation, and the PC games on ${NAME}’s own list once you’ve said yes to that game. The one exception is a developer command, gameslate drive, which, to test a plugin, can press keys into a window, send RetroArch a command, pause a program, write to the memory of an emulator it starts itself, and put a save into an emulator’s own profile. It does nothing unless you type it. As a project rule, none of ${NAME}’s plugins is for a game with anti-cheat. That is a rule for which plugins are built, not a check in the code.`,
    },
    {
        id: 'account',
        title: 'No account, no cloud',
        text: `${NAME} has no sign-up and no login, and no server of its own. It runs on your PC, and your phone talks to your PC.`,
    },
    {
        id: 'fetches',
        title: 'What it fetches, and when',
        list: [
            `A plugin you add: when you look it up and then confirm, ${NAME} fetches its description and its zip.`,
            `Updates for a plugin you added by its web address: on Linux about every hour, and on any system when you open Settings (at most once a minute), it looks for a newer version, and fetches that version’s zip when it installs. In the Windows build only opening Settings does this, not a timer. The plugins that come with ${NAME} are not checked.`,
            `Files a plugin pins by hash, when you build its maps. Of the plugins that come with ${NAME} only Ship of Harkinian has any: two, the source code of each port (Shipwright for Ocarina of Time, 2 Ship 2 Harkinian for Majora’s Mask), each fetched once, when you build that game’s maps.`,
            `${NAME}’s own releases, on Windows only, and only once you turn updates on in Settings: once a day, installing only a build whose signature checks out.`,
            'A guide site you save in a tab: once, whether it lets itself be shown in a frame, and its icon.',
            'The developer command gameslate drive, which a player does not need: when you ask it to run a game in BizHawk (drive tas or drive attract with --emulator bizhawk) it downloads the BizHawk emulator, checked against a pinned hash.',
        ],
        text: 'This is every fetch we know of. Each one tells the other end your PC’s internet address, as any download does. All go over https, from public addresses only, never your local network.',
    },
    {
        id: 'chat',
        title: 'What else leaves your PC',
        text: 'Chat is the only part that sends anything about your game, and only if you set it up: your phone sends your progress and your question to the AI service you chose, and a note only when you tap Ask AI on that note, with your own key, which stays on that phone. The one other thing that can leave is a problem report, and only when you choose “Open on GitHub (sends this text to GitHub)”, after you could read its text.',
    },
    {
        id: 'updates',
        title: 'How its own updates are checked',
        text: `The Linux download comes with a checksum, not a signature. On Windows, ${NAME} can update itself once you turn it on in Settings: it installs only a build whose signature checks out (the Windows installer itself is not signed yet), and goes back if the new one does not start.`,
    },
];

const safetyCard = s =>
    `<li class="card" data-safety="${esc(s.id)}"><h3>${esc(s.title)}</h3>${
        s.list ? `<ul>${s.list.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''
    }<p>${esc(s.text)}</p></li>`;

/** The safety section (SITE-15). */
export function safeSection() {
    return `<section id="safe" aria-labelledby="safe-title">
<h2 id="safe-title">Is it safe?</h2>
<p class="soft">${NAME} is free and open source, so everything on this list can be read in the <a href="${REPO_URL}" rel="noopener noreferrer">source</a>.</p>
<ul class="cards two">${SAFETY.map(safetyCard).join('')}</ul>
</section>`;
}

/* The same words as the README's "How AI is used here" (#313, origin/docs/313-readme at 62a5a39 when
 * written), sentence for sentence, with its links shown as their labels; the counts are the README's,
 * "as of" its date. A test holds each to the README once main's README has the section (SITE-17). */
export const AI_STATEMENT = [
    `Most of ${NAME} is written with AI. The code is written with Claude Code, Anthropic's coding assistant, and the commits credit it: as of 23 December 2026 (main at 017f4c9), 1,560 of this repository's 1,793 commits carry a \`Co-Authored-By: Claude\` line (Claude Opus and Claude Sonnet). The maintainer, Ryan Powell, directs the work, owns the project, and is responsible for what ships; he approves each release on GitHub.`,
    'What stands between AI-written code and a release, all of it in this repository:',
    'This does not mean the code is free of mistakes or has been audited by anyone outside the project. The hint chat is an AI too, and can be wrong, so treat its answers as hints.',
];
/** The README's five bullets under the second paragraph. */
export const AI_CHECKS = [
    'Tests live beside the code, and every bug fix gets a regression test; CI runs them on every push and pull request, and a nightly run mutates the code to find tests that cannot fail.',
    'What the app must do is written as numbered criteria in docs/specs, and a test fails if a criterion has no test naming it.',
    'Changes are read by separate review agents with their own checklists (correctness, security, data licensing, tests and more: .claude/agents).',
    "A game's memory addresses are never guessed: they are checked against the game's decompiled source or against the game's own screen (the rule).",
    "No game's files, art or text are committed: they are built on your PC from your own copy (the rule).",
];

/** The AI statement (SITE-17). */
export function aiSection() {
    return `<section id="ai" aria-labelledby="ai-title">
<h2 id="ai-title">How AI is used here</h2>
<div class="prose"><p>${esc(AI_STATEMENT[0])}</p><p>${esc(AI_STATEMENT[1])}</p><ul>${AI_CHECKS.map(c => `<li>${esc(c)}</li>`).join('')}</ul><p>${esc(AI_STATEMENT[2])}</p><p><a href="${REPO_URL}/issues" rel="noopener noreferrer">Report a mistake</a> · <a href="${REPO_URL}/commits/main" rel="noopener noreferrer">The history</a></p></div>
</section>`;
}

/* sources: windows-games.md ("Seen on Windows", the listed PC games), windows-memory.md (PlayStation in
 * RetroArch or DuckStation; only Castlevania tried there), the versions from the plugins' records */
/** What Windows reads, in full (SITE-11): the emulators only while the app does read them. */
export function windowsSection(support, { readsEmulators }) {
    const { entries } = siteGames(support, { readsEmulators });
    const pcOnLinux = entries
        .filter(e => e.system === 'PC' && e.windows === 'Missing')
        .map(e => e.title);
    const ports = windowsPcGames(support).map(g => `${g.name} ${inWords(g.versions)}`);
    const emulators = readsEmulators
        ? 'It reads PlayStation games in RetroArch or DuckStation. Of those, only Castlevania: Symphony of the Night has been tried there. '
        : 'It reads no game in an emulator yet. ';
    return `<section id="on-windows" aria-labelledby="on-windows-title">
<h2 id="on-windows-title">What does it read on Windows?</h2>
<p>Windows is in testing. ${emulators}It reads two PC games: ${esc(inWords(ports))}. They were checked place by place, not played through. Enemies have health bars there, but we haven’t watched one go down on Windows. Mods aren’t checked, and a modded game may show wrong things.</p>
<p>For now the other PC ports are read on Linux only: ${esc(inWords(pcOnLinux))}. So are the games of every other console.</p>
</section>`;
}

/** The page. */
export function renderDetailsPage(support, app) {
    return textPage({
        up: '../',
        title: `Every detail · ${NAME}`,
        description: `How to install ${NAME}, what happens the first time, and what it reads, fetches and sends.`,
        main: `<h1>Every detail</h1>
<p class="lead">How to install it, what happens the first time, and what it reads, fetches and sends.</p>
${getSection(support.release)}
${firstSection()}
${windowsSection(support, app)}
${safeSection()}
${aiSection()}`,
    });
}
