/*
 * A game's notes (docs/specs/site.md, SITE-31): what a player should know that the feature list
 * can't say, a few words each, last on its page. Any game can have them, and one with none has
 * no Notes section. A note is `[what it is about, what to know]`; `null` is the versions line,
 * made from the game's records. They are kept here until a plugin's own support file carries them
 * (#427). Sources: each plugin's README, "Limitations"; for the two ports also docs/plan-4of5.md
 * (Randomizer, 2026-12-12).
 */

const PORT_NOTES = [
    [
        'Randomizer',
        'Not supported. The Map, your place and your items still show, but the walkthrough is hidden, and a pin can name what the ordinary game keeps there.',
    ],
    ['Versions', null],
    [
        'Texture packs',
        'Supported: the maps and pictures are drawn from yours. A big pack makes the map build slower.',
    ],
    [
        'Cheats and extras',
        'Hearts, items and your place still come from the running game. We haven’t tested each one.',
    ],
    ['Mods that swap models', 'Not tested.'],
    [
        'Mods that change or add levels',
        'Not tested. The pins and the walkthrough describe the original game.',
    ],
];
const MASTER_QUEST = [
    'Master Quest',
    'Partly. Your place, items and hearts show. In the dungeons the Map leaves out the chests, Gold Skulltulas, enemies and people, because Master Quest moves them, and the walkthrough is hidden.',
];
/* the record is the port's, so what the cartridge is known to lack is said */
const CARTRIDGE_NOTES = [
    ['On the cartridge', 'The list above is the PC version’s. Here, enemies have no health bar.'],
    ['Maps', 'They need the PC version’s own file: oot.o2r or mm.o2r.'],
];

/** The two games that run as a PC port and, in an emulator, from the cartridge. */
const ZELDA = new Set(['ship-of-harkinian', '2ship2harkinian']);

/* mabelguide-gamecube's README, Limitations: seen in Twilight Princess and Pikmin */
const DOLPHIN_CORE_NOTE = [
    'RetroArch’s Dolphin core',
    'Update it first. One from before 23 October 2026 can freeze this game by itself.',
];

const GAME_NOTES = {
    'hollow-knight': [
        ['Enemies and bosses', 'They aren’t on the Map yet.'],
        [
            'Rooms the game’s map leaves out',
            'In a shop, for one, your arrow waits where you went in.',
        ],
        ['Mods and other versions', 'Not read: only the version listed above, without mods.'],
    ],
    blasphemous: [
        [
            'Rooms the game’s map leaves out',
            'Your arrow goes away there, and comes back when you do.',
        ],
    ],
    'chrono-trigger': [
        [
            'Places that change',
            'The Map draws each place as it is on the disc. A wall that opens later still looks shut.',
        ],
    ],
    'final-fantasy-vii': [
        [
            'Side quests',
            'Missions ticks five lists of them. The rest are in the Manual, without a tick.',
        ],
    ],
    'final-fantasy-tactics': [
        [
            'Battlefields that change',
            'The Map draws each one as the battle starts. A gate that opens later still looks shut.',
        ],
    ],
    xenogears: [
        ['Health in a battle', 'It stays as it was when the fight began, and catches up after it.'],
    ],
    pikmin: [DOLPHIN_CORE_NOTE],
    'legend-of-mana': [
        ['The World Map', 'The Lands you have placed aren’t on it. Items lists them.'],
    ],
};

/* read from the port and from the disc, each with something of its own to know */
const TWILIGHT_PRINCESS_NOTES = {
    PC: [
        ['Maps', 'They need your own US GameCube disc image, the one Dusklight plays from.'],
        ['Windows', 'Dusklight isn’t read there yet.'],
    ],
    GameCube: [DOLPHIN_CORE_NOTE],
};

/** Whether this entry is one of the Zelda ports, which have a page of their own. */
export const isZeldaPort = entry => entry.system === 'PC' && ZELDA.has(entry.gameId);

/** An entry's notes, in order; none is an empty list. */
export function notesOf(entry) {
    if (isZeldaPort(entry))
        return entry.gameId === 'ship-of-harkinian' ? [...PORT_NOTES, MASTER_QUEST] : PORT_NOTES;
    if (ZELDA.has(entry.gameId)) return CARTRIDGE_NOTES;
    if (entry.gameId === 'twilight-princess') return TWILIGHT_PRINCESS_NOTES[entry.system] ?? [];
    return GAME_NOTES[entry.gameId] ?? [];
}
