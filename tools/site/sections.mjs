/*
 * The front page's sections for a new player's five questions (docs/specs/site.md, SITE-10 to
 * 17): does it work with my game, on my PC, how do I install it, is it safe, what will I see. The
 * words are the writer's own (the maintainer, 2026-12-23) and each sentence names what it rests on
 * in the comment above it, for a reviewer. What it says of the app is what the latest release has
 * (v2.4.2 when this was written); the labels in quotes are the app's own (APP_WORDS, held by a
 * test to packages/web/src).
 */
import { WINDOWS_PC_GAMES, supportRows } from './support.mjs';
import { DEMO_PATH, INSTALL_URL, REPO_URL, RELEASES_URL, esc } from './shell.mjs';

/** Every label the page quotes from the app, as the app writes it (a test finds each in its source). */
export const APP_WORDS = [
    'Let other devices on this network connect',
    'Share with another device',
    'Show QR code',
    'Add a device',
    'Review files',
    'Allow and build',
    'Launch a game through GameSlate to start',
    'Report a problem',
    'Open on GitHub (sends this text to GitHub)',
];

/** The page for Ship of Harkinian, from the front page's table. */
export const SOH_PATH = 'shipofharkinian/';

/* sources: windows-memory.md (PlayStation in RetroArch or DuckStation; WINMEM-02's fixed list),
 * windows-games.md (the listed PC games, WINGAME-01, and "Seen on Windows"), the README's install steps */
const WORKS_LEAD =
    'GameSlate runs on a gaming PC with Windows, or with Linux on an x86-64 processor, and shows on any phone or tablet in the same home network, in its browser. On Windows it reads PlayStation games in RetroArch or DuckStation. ' +
    WINDOWS_PC_GAMES;

/** The "Does it work for me?" section (SITE-10, SITE-11). */
export function worksSection(support) {
    const { rows, unseen, release } = supportRows(support);
    const body = rows
        .map(r => {
            const builds = r.builds.map(b => `<span class="line">${esc(b.label)}</span>`).join('');
            const how = r.builds.map(b => `<span class="line">${esc(b.how)}</span>`).join('');
            return `<tr data-game="${esc(r.gameId)}"><th scope="row" data-label="Game">${esc(r.title)}</th><td data-label="Version">${builds}</td><td data-label="Linux">${how}</td><td data-label="Windows">${esc(r.windows)}</td></tr>`;
        })
        .join('\n');
    return `<section id="works" class="wrap" aria-labelledby="works-title">
<h2 id="works-title">Does it work for me?</h2>
<p class="intro">${esc(WORKS_LEAD)}</p>
<p class="intro">Only games it has been seen working with are listed, with the version they were checked on. A game that is not here has not been seen working yet, even where GameSlate has a plugin for it.</p>
<table class="support" data-release="${esc(release)}">
<caption>${rows.length} games seen working, from the plugins in GameSlate ${esc(release.replace(/^v/, ''))}</caption>
<thead><tr><th scope="col">Game</th><th scope="col">Version</th><th scope="col">Linux</th><th scope="col">Windows</th></tr></thead>
<tbody>
${body}
</tbody>
</table>
<ul class="notes">
<li>“Seen working” is the plugin’s own record: a run of that version checked against the game’s screen, or, for Wind Waker, Sonic Adventure, Demon’s Souls and Sonic Unleashed, a shared save that was loaded (the Linux column says which, build by build). Linux is where the plugins are made and checked.</li>
<li>${unseen} more games have a plugin whose only record is a run of the game’s attract mode, or tests. They are not listed.</li>
<li>Windows: of the console games, only Castlevania: Symphony of the Night has been tried on Windows, by reading its memory in RetroArch and DuckStation and a title-screen read. The other PlayStation games use the same reader there and are not claimed until seen. The two PC ports were checked place by place, not played through; enemies have health bars there, but one going down has not been watched on Windows. Mods are not checked, and a modded game may show wrong things.</li>
<li>Ship of Harkinian: GameSlate 2.4.2 reads version 9.1.2 only, on Linux. Releases after it also read 9.3.3, on Linux and on Windows. <a href="${SOH_PATH}">Ship of Harkinian, in detail</a>.</li>
</ul>
</section>`;
}

/* sources: README.md "Install" (v2.4.2: the same as main's), deploy/windows/README-tester.md,
 * docs/specs/windows-installer.md, docs/specs/linux-install.md (the one-line installer is in main,
 * in no release) */
/** The install section (SITE-13). */
export function getSection() {
    return `<section id="get" class="wrap" aria-labelledby="get-title">
<h2 id="get-title">How do I install it?</h2>
<p class="intro">Download the latest release for your PC, start it, and open the link it gives you on your phone. This is all there is to it today: a one-line installer for Linux is not finished.</p>
<div class="get">
<div class="card"><h3>Windows</h3><ol><li>Download <code>GameSlate-…-Setup.exe</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a> and run it. It is not signed yet, so Windows may say “Windows protected your PC”: choose “More info”, then “Run anyway”.</li><li>Choose Install. It asks nothing and needs no administrator password.</li><li>Leave “Run GameSlate now” ticked and finish. GameSlate opens in your browser and waits in the tray, by the clock.</li></ol></div>
<div class="card"><h3>Linux</h3><ol><li>Download <code>gameslate-….tar.gz</code> from the <a href="${RELEASES_URL}" rel="noopener noreferrer">latest release</a>, check it against the <code>.sha256</code> beside it, and unpack it into <code>~/.local/share/gameslate</code>.</li><li>Unpack Node.js 22 or newer into its <code>node</code> folder: GameSlate does not bring one.</li><li>Copy its <code>bin</code> launchers into <code>~/.local/bin</code> and start <code>gameslate daemon</code>, or as a service at login. The exact commands are in the <a href="${INSTALL_URL}" rel="noopener noreferrer">install steps</a>.</li></ol></div>
</div>
<p class="cta"><a class="btn" href="${DEMO_PATH}">Try the live demo first</a><a class="btn btn-ghost" href="${REPO_URL}" rel="noopener noreferrer">Read the source</a></p>
</section>`;
}

/* sources: NetworkSwitch.tsx, SettingsSections.tsx ("Show QR code"), PairingSection.tsx,
 * PluginFiles.tsx and PluginBuilds.tsx (the build's switch and buttons), ShellChrome.tsx (the
 * Map's words before a build), NoGameBanner.tsx, deploy/windows/README-tester.md (the disc, the
 * tray), the README's step 5 (the launch option is the consent), gaming-pc.md (the build's time) */
export const FIRST_STEPS = [
    {
        id: 'open',
        title: 'Open GameSlate on the PC',
        text: 'On Windows it opens by itself. On Linux open http://localhost:4310/ in a browser on the PC. At first it answers only that PC.',
    },
    {
        id: 'phone',
        title: 'Connect your phone or tablet',
        text: 'On the PC, open Settings (the cog), then “Share with another device”, and turn on “Let other devices on this network connect”. Choose “Show QR code” and scan it with your phone. The page walks you through installing GameSlate’s certificate, so it can run over https. On Windows, answer the firewall’s question with Allow.',
    },
    {
        id: 'pair',
        title: 'Add the phone, if you want it to change things',
        text: 'A device sees nothing of GameSlate until you add it. On the PC choose “Add a device”, then scan its code or type its short code.',
    },
    {
        id: 'game',
        title: 'Start your game',
        text: 'On Linux, start it through GameSlate: for a PC game in Steam, set the game’s launch options to ~/.local/bin/gameslate run -- %command%. That is your yes to GameSlate reading that game, and until then the app says “Launch a game through GameSlate to start”. A console game started from Steam uses a wrapper shortcut instead, named for the system (n64-gameslate, ps1-gameslate, ngc-gameslate, dreamcast-gameslate, and ps3-gameslate and xbox360-gameslate for PS3 and Xbox 360); the install steps list them all. On Windows, start RetroArch (PCSX-ReARMed) or DuckStation with your disc, kept in a Games\\PSX or ROMs\\psx folder in your user folder, which GameSlate looks in by itself. In releases after 2.4.2, start Ship of Harkinian or 2 Ship 2 Harkinian there as you always do, and press Allow the first time GameSlate asks to read it.',
    },
    {
        id: 'build',
        title: 'Build the maps',
        text: 'The maps are drawn on your PC from your own copy of the game, so there are none until you build them. In Settings, open Games and choose the game, then choose “Review files”, read what it asks to read and choose “Allow and build”. The first build of a big game takes minutes: Ocarina of Time, with a texture pack, took about eleven on the maintainer’s PC. Later builds redo only what changed.',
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
    return `<section id="first" class="wrap" aria-labelledby="first-title">
<h2 id="first-title">What happens the first time</h2>
<p class="intro">After the install, in order.</p>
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
        text: 'On Linux GameSlate opens the game’s memory for reading only. On Windows it asks Windows for the right to read and look at the program, and for no other. It reads only a game you started through GameSlate on Linux, and on Windows only RetroArch and DuckStation, and the PC games on GameSlate’s own list once you’ve said yes to that game. The one exception is a developer command, gameslate drive, which, to test a plugin, can press keys into a window, send RetroArch a command, pause a program, write to the memory of an emulator it starts itself, and put a save into an emulator’s own profile. It does nothing unless you type it. As a project rule, none of GameSlate’s plugins is for a game with anti-cheat. That is a rule for which plugins are built, not a check in the code.',
    },
    {
        id: 'account',
        title: 'No account, no cloud',
        text: 'GameSlate has no sign-up and no login, and no server of its own. It runs on your PC, and your phone talks to your PC.',
    },
    {
        id: 'fetches',
        title: 'What it fetches, and when',
        list: [
            'A plugin you add: when you look it up and then confirm, GameSlate fetches its description and its zip.',
            'Updates for a plugin you added by its web address: on Linux about every hour, and on any system when you open Settings (at most once a minute), it looks for a newer version, and fetches that version’s zip when it installs. In the Windows build only opening Settings does this, not a timer. The plugins that come with GameSlate are not checked.',
            'Files a plugin pins by hash, when you build its maps. Of the plugins that come with GameSlate only Ship of Harkinian has any: two, the source code of each port (Shipwright for Ocarina of Time, 2 Ship 2 Harkinian for Majora’s Mask), each fetched once, when you build that game’s maps.',
            'GameSlate’s own releases, on Windows only, and only once you turn updates on in Settings: once a day, installing only a build whose signature checks out.',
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
];

const safetyCard = s =>
    `<li class="card" data-safety="${esc(s.id)}"><h3>${esc(s.title)}</h3>${
        s.list ? `<ul>${s.list.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''
    }<p>${esc(s.text)}</p></li>`;

/** The safety section (SITE-15). */
export function safeSection() {
    return `<section id="safe" class="wrap" aria-labelledby="safe-title">
<h2 id="safe-title">Is it safe?</h2>
<p class="intro">GameSlate is free and open source, so everything on this list can be read in the <a href="${REPO_URL}" rel="noopener noreferrer">source</a>.</p>
<ul class="cards two">${SAFETY.map(safetyCard).join('')}</ul>
</section>`;
}

/* The same words as the README's "How AI is used here" (#313, origin/docs/313-readme at 62a5a39 when
 * written), sentence for sentence, with its links shown as their labels; the counts are the README's,
 * "as of" its date. A test holds each to the README once main's README has the section (SITE-17). */
export const AI_STATEMENT = [
    "Most of GameSlate is written with AI. The code is written with Claude Code, Anthropic's coding assistant, and the commits credit it: as of 23 December 2026 (main at 017f4c9), 1,560 of this repository's 1,793 commits carry a `Co-Authored-By: Claude` line (Claude Opus and Claude Sonnet). The maintainer, Ryan Powell, directs the work, owns the project, and is responsible for what ships; he approves each release on GitHub.",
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
    return `<section id="ai" class="wrap" aria-labelledby="ai-title">
<h2 id="ai-title">How AI is used here</h2>
<div class="prose"><p>${esc(AI_STATEMENT[0])}</p><p>${esc(AI_STATEMENT[1])}</p><ul>${AI_CHECKS.map(c => `<li>${esc(c)}</li>`).join('')}</ul><p>${esc(AI_STATEMENT[2])}</p><p><a href="${REPO_URL}/issues" rel="noopener noreferrer">Report a mistake</a> · <a href="${REPO_URL}/commits/main" rel="noopener noreferrer">The history</a></p></div>
</section>`;
}
