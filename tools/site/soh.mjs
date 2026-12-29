/*
 * The page for Ship of Harkinian, at the site's `shipofharkinian/` (docs/specs/site.md, SITE-16):
 * which version works, what it shows, what is not tracked yet and how to report a problem. What it
 * says of the plugin is the plugin's README as the release carries it (gameslate-shipofharkinian
 * v0.8.10 in GameSlate v2.4.2), "Limitations" and "Map" and "Vitals, Inventory, Missions &
 * Reference"; the versions come from the support data, so they cannot say more than it does, but for the ones
 * read on Windows, which support.mjs keeps by hand (SITE-11).
 */
import { LINUX_LATER, SEEN_HOW, WINDOWS_PC_GAMES } from './support.mjs';
import { DEMO_PATH, REPO_URL, RELEASES_URL, SOH_REPO_URL, esc, pageShell } from './shell.mjs';

/** The game ids of the plugin's two games. */
export const SOH_GAMES = ['ship-of-harkinian', '2ship2harkinian'];
/** The version of Ship of Harkinian that is current, and not read by the release the page describes (2.4.2; gameslate-shipofharkinian#6). */
export const SOH_CURRENT = '9.3.3';

export const SHOWS = [
    {
        id: 'map',
        title: 'Map',
        text: 'Your own maps of each place in Ocarina of Time and Majora’s Mask, with the rooms and floors, in 3D if you tilt it. They are drawn on your PC from your own copy of the game (its oot.o2r or mm.o2r archive), so there is no map until you build them. On them: where Link is and which way he faces, the enemies and people near him, and pins for chests, Gold Skulltulas and Pieces of Heart in chests, ticked off as the game records them.',
    },
    {
        id: 'inventory',
        title: 'Inventory',
        text: 'Hearts, magic, rupees, small keys and the Gold Skulltula count, and your items and equipment laid out like the game’s own subscreen.',
    },
    {
        id: 'missions',
        title: 'Missions',
        text: 'A walkthrough of thirteen chapters, from Kokiri Forest to Ganon’s Castle, ticked off from your save; the main and side quests; and checklists of Gold Skulltulas, Pieces of Heart and chests. The checklists are empty until the maps are built.',
    },
    {
        id: 'ref',
        title: 'Ref and Chat',
        text: 'Reference pages for the medallions, stones, songs and secrets, opened as your spoiler level allows, and a hint chat with your own key that knows your progress.',
    },
];

export const NOT_TRACKED = [
    'On the title screen and the file select, the inventory, hearts, rupees and quest read “Not tracked”: the game has not loaded your file yet.',
    'Seven of the 34 Pieces of Heart in the checklist are never ticked: a Tektite grotto’s, the fishing and horseback archery prizes, the Lost Dog, the 50-token Gold Skulltula reward and the two frog prizes.',
    'Pieces of Heart outside chests have no pin on the map, and neither do the exits of Ocarina of Time’s places. The checklist still lists the hearts.',
    'Some chests and Gold Skulltulas the game makes while you play, such as those from bean patches and in hidden grottos, have no pin. The checklists still list and tick them.',
    'A locked door’s key is counted for the dungeon you are in, and a route can cut straight across a room, through a wall, a ledge or water.',
    'On a Master Quest file the walkthrough, the reference and the checklists describe the ordinary game and can mislead. Randomizer files are not supported.',
    'Other players and a timeline are not shown.',
];

export const REPORT_STEPS = [
    'In GameSlate, open Settings, then About. If something went wrong inside GameSlate, “Report a problem” shows the text it would send, and sends nothing until you choose “Open on GitHub (sends this text to GitHub)”.',
    'For anything else, such as a chest that did not tick or a map that is wrong, open an issue on the plugin’s page and say which game and version you play, what the app showed and what the game showed.',
];

const list = items => `<ul class="plain">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;

/** The page. `support` is tools/site/support.json. */
export function renderSohPage(support) {
    const soh = support.plugins.find(p => p.id === 'shipofharkinian');
    if (!soh) throw new Error('the support data has no shipofharkinian plugin');
    const games = SOH_GAMES.map(id => {
        const g = soh.games.find(x => x.gameId === id);
        if (!g) throw new Error(`the support data has no game ${id}`);
        const builds = g.builds
            .filter(b => b.verification in SEEN_HOW)
            .map(
                b =>
                    `<li data-build="${esc(b.id)}">${esc(b.label)}: ${esc(SEEN_HOW[b.verification])}</li>`,
            )
            .join('');
        return `<div class="card" data-game="${esc(id)}"><h3>${esc(g.title)}</h3><ul>${builds}</ul></div>`;
    }).join('');
    const shows = SHOWS.map(
        s =>
            `<li class="card" data-shows="${esc(s.id)}"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`,
    ).join('');
    const main = `<div class="wrap hero hero-text">
<div>
<p class="kicker">Ship of Harkinian</p>
<h1>GameSlate for Ship of Harkinian</h1>
<p class="lede">The Legend of Zelda: Ocarina of Time on the PC port, with its map, your items and what is left to do on your phone. The plugin also covers Majora’s Mask, read from 2 Ship 2 Harkinian, and the N64 cartridges in an emulator. It is made first for Ocarina of Time, and each GameSlate release reads only certain versions of each port, so check yours.</p>
<p class="cta"><a class="btn" href="#version">Which version?</a><a class="btn btn-ghost" href="../">Back to GameSlate</a></p>
</div>
</div>
<section id="version" class="wrap" aria-labelledby="version-title">
<h2 id="version-title">Which version works</h2>
<p class="intro">These are the versions seen working, from the plugin in GameSlate ${esc(support.release.replace(/^v/, ''))}, on Linux. ${esc(WINDOWS_PC_GAMES)}</p>
<div class="cards two">${games}</div>
<p class="note-block">Not supported in that release: any other version of the two ports, Ship of Harkinian ${esc(SOH_CURRENT)}, the current release in December 2026, among them (<a href="${SOH_REPO_URL}/issues/6" rel="noopener noreferrer">gameslate-shipofharkinian#6</a>); the US 1.0 and 1.1 cartridge images; and randomizer files. Releases after it also read Ship of Harkinian ${esc(LINUX_LATER['ship-of-harkinian'].join(', '))} and 2 Ship 2 Harkinian ${esc(LINUX_LATER['2ship2harkinian'].join(', '))} on Linux. GameSlate matches the game’s build id against the versions the plugin lists and does not guess at one it does not list; what the app then says is still rough, and is being made plain (<a href="${REPO_URL}/issues/317" rel="noopener noreferrer">#317</a>, <a href="${SOH_REPO_URL}/issues/6" rel="noopener noreferrer">gameslate-shipofharkinian#6</a>). The N64 ROM builds give the game’s cartridge icons, and the maps still need the port’s own archive (oot.o2r or mm.o2r).</p>
</section>
<section id="shows" class="wrap" aria-labelledby="shows-title">
<h2 id="shows-title">What it shows</h2>
<ul class="cards two">${shows}</ul>
</section>
<section id="not-tracked" class="wrap" aria-labelledby="not-tracked-title">
<h2 id="not-tracked-title">What it does not track yet</h2>
<p class="intro">As the plugin’s own list says it. Not yet confirmed either: a whole game played through with every chest, Gold Skulltula and Piece of Heart ticking when it should (<a href="${REPO_URL}/issues/308" rel="noopener noreferrer">the epic</a>).</p>
${list(NOT_TRACKED)}
</section>
<section id="report" class="wrap" aria-labelledby="report-title">
<h2 id="report-title">Report a problem</h2>
${list(REPORT_STEPS)}
<p class="cta"><a class="btn" href="${SOH_REPO_URL}/issues" rel="noopener noreferrer">The plugin’s issues</a><a class="btn btn-ghost" href="${RELEASES_URL}" rel="noopener noreferrer">Get GameSlate</a><a class="btn btn-ghost" href="../${DEMO_PATH}">Try the live demo</a></p>
</section>`;
    return pageShell({
        up: '../',
        title: 'GameSlate for Ship of Harkinian: which version, what it shows',
        description:
            'Which version of Ship of Harkinian GameSlate reads, what it shows, what it does not track yet, and how to report a problem.',
        nav: '<a class="optional" href="#version">Version</a><a class="optional" href="#not-tracked">Not tracked</a><a class="optional" href="#report">Report a problem</a>',
        main,
    });
}
