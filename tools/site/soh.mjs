/*
 * The page for Ship of Harkinian, at the site's `shipofharkinian/` (docs/specs/site.md, SITE-16):
 * which version works, what it shows, what is not tracked yet and how to report a problem. What it
 * says of the plugin is the plugin's own record: both games' README ("Map", "Vitals, Inventory,
 * Missions & Reference", "Limitations") and support.json, read at READ_AGAINST. The versions of
 * the ports come from the support data, so they cannot say more than it does.
 */
import { NEEDS_NEXT } from './game-page.mjs';
import { needsNext } from './reach.mjs';
import { compareVersions } from './sdk.mjs';
import { SEEN_HOW } from './support.mjs';
import { DEMO_PATH, NAME, REPO_URL, SOH_PATH, SOH_REPO_URL, esc, textPage } from './shell.mjs';

/** The game ids of the plugin's two games. */
export const SOH_GAMES = ['ship-of-harkinian', '2ship2harkinian'];

/** The plugin version whose record SHOWS and NOT_TRACKED were last read against. Once a newer one is out
 * the page says so, and a test fails when a Mabel release carries it (SITE-20): read what changed in both games' README.md and
 * support.json since this version, correct the lists, then name the new one here. */
export const READ_AGAINST = '0.8.54';

export const SHOWS = [
    {
        id: 'map',
        title: 'Map',
        text: 'Your own maps of each place in Ocarina of Time and Majora’s Mask, floor by floor, in 3D if you tilt them. They are drawn on your PC from your own copy of the game (its oot.o2r or mm.o2r archive), once you say yes to that. On them: where Link is and which way he faces, the enemies and people near him, a health bar on most enemies, the ways out, and pins for chests, keys, Gold Skulltulas, Stray Fairies and Pieces of Heart, ticked off as the game records them.',
    },
    {
        id: 'items',
        title: 'Items',
        text: 'Hearts, magic, rupees and small keys, and your items, masks and equipment laid out like the game’s own subscreens, with the game’s own pictures. Tap one to read what it does and where it comes from.',
    },
    {
        id: 'missions',
        title: 'Missions',
        text: 'A walkthrough of the whole story, ticked off from your save: thirteen chapters in Ocarina of Time, eleven in Majora’s Mask. The side quests, and checklists of the Pieces of Heart, with Gold Skulltulas and chests in Ocarina of Time and Owl Statues in Majora’s Mask. Majora’s Mask also has the Bombers’ Notebook, set against the three-day clock.',
    },
    {
        id: 'manual',
        title: 'Manual and Chat',
        text: 'Reference pages for the story so far, the characters, the controls, the songs, the items you have found and the enemies. They fill in as you play, as your spoiler level allows. And a hint chat with your own key that knows your progress.',
    },
];

export const NOT_TRACKED = [
    'Built, but not yet checked in play, only on prepared saves or against the game’s code: the walkthrough’s steps, the Whole map of Hyrule or Termina, the buttons that show an item or a side quest on the Map, the lists of keys, hearts and bigger bags, the enemies page, and the tips on how to beat each enemy.',
    'On the title screen and the file select, the inventory, hearts, rupees and quest read “Not tracked”: the game has not loaded your file yet.',
    'Three of Ocarina of Time’s 36 Pieces of Heart are never ticked: the child’s fishing prize, the 1,000-point horseback archery prize and the Lost Dog’s.',
    'Not marked on the Map: the chests in Mido’s house and the Treasure Chest Game in Ocarina of Time, and the Gossip Stones’ Piece of Heart in Majora’s Mask.',
    'The pins of Ganondorf, Ganon and Majora are never ticked.',
    'A few enemies have no health bar, such as Barinade and the Beamos of Majora’s Mask: the game keeps no count for them that would mean anything. On the N64 cartridges no enemy has one.',
    'A place is drawn as you first find it: the Market keeps its childhood look once it lies in ruins, and most of what spring brings to the mountains of Majora’s Mask is not marked.',
    'A dungeon that hides the rooms you have not entered stays flat when you tilt it, unless Spoilers is set to Everything.',
    'A route covers the place you are in, not the way from one place to another. It can cut straight across a room, through a wall, a ledge or water, and a locked door’s key is counted for the dungeon you are in.',
    'On a Master Quest file the walkthrough is hidden and the dungeons’ chests, Gold Skulltulas, enemies and people have no pins. Routes there follow the ordinary dungeons and can mislead.',
    'Randomizer files are not supported, in either game. The walkthrough is hidden, and names on the Map and in the side quests are the ordinary game’s, so they can be wrong.',
    'On Windows, with the port outside your Games folder, there are no maps until you say yes to its own folder: Settings asks once the game is being read.',
    'Other players are not shown.',
];

export const REPORT_STEPS = [
    `If something went wrong inside ${NAME}, open its Settings, then “Report a problem”. It shows the text it would send, and sends nothing until you choose “Open on GitHub (sends this text to GitHub)”.`,
    'For anything else, such as a chest that did not tick or a map that is wrong, open an issue on the plugin’s page and say which game and version you play, what the app showed and what the game showed.',
];

const list = items => `<ul class="plain">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;

/* a plugin comes out without anybody reading these lists again */
const readAgainst = version =>
    compareVersions(version, READ_AGAINST) > 0
        ? `<p class="soft" data-read-against>The lists below are from version ${READ_AGAINST} of the plugin. Version ${esc(version)} has come out since.</p>`
        : '';

/** The plugin the page is about: with none listed there is no page. */
export const SOH_PLUGIN = 'shipofharkinian';

/** The site's file of it, by its path: none when the plugin isn't listed (SITE-52). */
export const sohPages = support =>
    support.plugins.some(p => p.id === SOH_PLUGIN)
        ? { [`${SOH_PATH}index.html`]: renderSohPage(support) }
        : {};

/** The page. `support` is the plugins' support data. */
export function renderSohPage(support) {
    const soh = support.plugins.find(p => p.id === SOH_PLUGIN);
    if (!soh) throw new Error('the support data has no shipofharkinian plugin');
    const games = SOH_GAMES.map(id => {
        const g = soh.games.find(x => x.gameId === id);
        if (!g) throw new Error(`the support data has no game ${id}`);
        const builds = g.builds
            .filter(b => b.verification in SEEN_HOW)
            .map(
                b =>
                    `<li data-build="${esc(b.id)}">${esc(b.label)}: ${esc(SEEN_HOW[b.verification])}${needsNext(support, { plugin: soh, game: g, builds: [b] }) === 'all' ? `. ${esc(NEEDS_NEXT)}` : ''}</li>`,
            )
            .join('');
        return `<li class="card" data-game="${esc(id)}"><h3>${esc(g.title)}</h3><ul>${builds}</ul></li>`;
    }).join('');
    const shows = SHOWS.map(
        s =>
            `<li class="card" data-shows="${esc(s.id)}"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`,
    ).join('');
    const main = `<h1>${NAME} for Ship of Harkinian</h1>
<p class="lead">The Legend of Zelda: Ocarina of Time on the PC port, with its map, your items and what is left to do on your phone. The plugin also covers Majora’s Mask, read from 2 Ship 2 Harkinian, and the N64 cartridges in an emulator. It reads only certain versions of each port, so check yours. Randomizer files aren’t supported.</p>
<p class="cta"><a class="btn" href="#version">Which version?</a><a class="btn line" href="../#games">All games</a></p>
<section id="version" aria-labelledby="version-title">
<h2 id="version-title">Which version works</h2>
<p class="soft">These are the versions seen working, each with the system it was seen on.</p>
<ul class="cards two">${games}</ul>
<p>Not supported yet: any version of the two ports that is not named above; the US 1.0 and 1.1 cartridge images; and randomizer files. ${NAME} matches the game’s build id against the versions the plugin lists and does not guess at one it does not list: the app then says that this version isn’t supported yet, and which ones work. The N64 ROM builds give the game’s cartridge icons, and the maps still need the port’s own archive (oot.o2r or mm.o2r).</p>
</section>
<section id="shows" aria-labelledby="shows-title">
<h2 id="shows-title">What it shows</h2>
${readAgainst(soh.version)}
<ul class="cards two">${shows}</ul>
</section>
<section id="not-tracked" aria-labelledby="not-tracked-title">
<h2 id="not-tracked-title">What it does not track yet</h2>
<p class="soft">In short, from the plugin’s own list. Not yet confirmed either: a whole game played through with every chest, Gold Skulltula and Piece of Heart ticking when it should (<a href="${REPO_URL}/issues/308" rel="noopener noreferrer">the epic</a>).</p>
${list(NOT_TRACKED)}
</section>
<section id="report" aria-labelledby="report-title">
<h2 id="report-title">Report a problem</h2>
${list(REPORT_STEPS)}
<p class="cta"><a class="btn" href="${SOH_REPO_URL}/issues" rel="noopener noreferrer">The plugin’s issues</a><a class="btn line" href="../#get">Get ${NAME}</a><a class="btn line" href="../${DEMO_PATH}">Try the demo</a></p>
</section>`;
    return textPage({
        up: '../',
        title: `${NAME} for Ship of Harkinian: which version, what it shows`,
        description: `Which version of Ship of Harkinian ${NAME} reads, what it shows, what it does not track yet, and how to report a problem.`,
        main,
    });
}
