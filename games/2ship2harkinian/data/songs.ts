/* Hand-written Majora's Mask reference data (names, places, timings), shared by the catalogue and the schedule. */

export type MmNote = 'A' | 'up' | 'down' | 'left' | 'right';

export interface MmOcarinaSongMeta {
    id: string;
    name: string;
    notes: MmNote[];
    effect: string;
    category: 'utility' | 'story';
    /** Secret time songs unlocked automatically once `song_time` is learned */
    unlockedBy?: string;
}

export const MM_OCARINA_SONGS: MmOcarinaSongMeta[] = [
    {
        id: 'song_time',
        name: 'Song of Time',
        notes: ['right', 'A', 'down', 'right', 'A', 'down'],
        effect: 'Saves progress and rewinds to Dawn of the First Day.',
        category: 'utility',
    },
    {
        id: 'song_inverted_time',
        name: 'Inverted Song of Time',
        notes: ['down', 'A', 'right', 'down', 'A', 'right'],
        effect: "Slows Termina's clock to 1/3 speed (play right after Dawn of Day 1!).",
        category: 'utility',
        unlockedBy: 'song_time',
    },
    {
        id: 'song_double_time',
        name: 'Song of Double Time',
        notes: ['right', 'right', 'A', 'A', 'down', 'down'],
        effect: 'Jumps forward to the chosen hour on the current day/night.',
        category: 'utility',
        unlockedBy: 'song_time',
    },
    {
        id: 'song_healing',
        name: 'Song of Healing',
        notes: ['left', 'right', 'down', 'left', 'right', 'down'],
        effect: 'Heals troubled spirits and seals sorrow into masks.',
        category: 'utility',
    },
    {
        id: 'song_soaring',
        name: 'Song of Soaring',
        notes: ['down', 'left', 'up', 'down', 'left', 'up'],
        effect: 'Warps instantly to any activated Owl Statue (or dungeon entrance).',
        category: 'utility',
    },
    {
        id: 'song_epona',
        name: "Epona's Song",
        notes: ['up', 'left', 'right', 'up', 'left', 'right'],
        effect: 'Summons Epona outdoors and yields fresh milk from cows.',
        category: 'utility',
    },
    {
        id: 'song_storms',
        name: 'Song of Storms',
        notes: ['A', 'down', 'up', 'A', 'down', 'up'],
        effect: "Summons cleansing rain, waters Magic Beans, and breaks Sharp's curse.",
        category: 'utility',
    },
    {
        id: 'song_sonata',
        name: 'Sonata of Awakening',
        notes: ['up', 'left', 'up', 'left', 'A', 'right', 'A'],
        effect: 'Raises Woodfall Temple and wakes sleeping figures (including Captain Keeta).',
        category: 'story',
    },
    {
        id: 'song_goron_lullaby',
        name: 'Goron Lullaby',
        notes: ['A', 'right', 'left', 'A', 'right', 'left', 'right', 'A'],
        effect: "Calms the Goron Baby and lulls Biggoron off Snowhead's blizzard path.",
        category: 'story',
    },
    {
        id: 'song_bossa_nova',
        name: 'New Wave Bossa Nova',
        notes: ['left', 'up', 'left', 'right', 'down', 'left', 'right'],
        effect: "Restores Lulu's voice at Zora Cape and summons the Giant Turtle.",
        category: 'story',
    },
    {
        id: 'song_elegy',
        name: 'Elegy of Emptiness',
        notes: ['right', 'left', 'right', 'down', 'right', 'up', 'left'],
        effect: 'Leaves up to four statues (Human, Deku, Goron, Zora) on Stone Tower switches.',
        category: 'story',
    },
    {
        id: 'song_oath',
        name: 'Oath to Order',
        notes: ['right', 'down', 'A', 'down', 'right', 'up'],
        effect: 'Calls the Four Giants atop the Clock Tower on the Final Night.',
        category: 'story',
    },
];

export interface MmQuickRefCard {
    id: string;
    title: string;
    badge: string;
    rows: Array<{ label: string; detail: string }>;
}

export const MM_QUICK_REFERENCE_CARDS: MmQuickRefCard[] = [
    {
        id: 'cycle_persistence',
        title: 'Song of Time — Kept vs Reset',
        badge: '3-Day Cycle',
        rows: [
            {
                label: 'Kept Forever',
                detail: "All Masks, Ocarina Songs, Boss Remains, Major Gear (Bow, Hookshot, Lens, Mirror Shield, Gilded & Great Fairy's Sword), Empty Bottles, Heart Pieces, Quiver/Bomb Bag/Wallet tiers, Owl Warps & Banked Rupees.",
            },
            {
                label: 'Resets to Day 1',
                detail: 'Pocket Rupees (deposit at West Clock Town Bank first!), Arrows/Bombs/Sticks/Nuts/Beans/Kegs, Bottle contents, Stray Fairies, Dungeon Keys, Razor Sword & Title Deeds/Letters.',
            },
        ],
    },
    {
        id: 'transformation_forms',
        title: 'Transformation Forms',
        badge: 'Abilities',
        rows: [
            {
                label: 'Deku Link',
                detail: 'Deku Flower launch, water-skipping (up to 5 hops), Magic Bubble shot & Deku Pipes.',
            },
            {
                label: 'Goron Link',
                detail: 'Curl + hold A for spiked high-speed roll (uses Magic), Goron Pound switches, Lava walk & Powder Kegs.',
            },
            {
                label: 'Zora Link',
                detail: 'Fast dolphin swim + R-button electric barrier, sink & walk underwater, Double Fin Boomerangs.',
            },
            {
                label: 'Fierce Deity',
                detail: 'Boss rooms only — Z-target + B fires ranged Sword Beams using Magic.',
            },
        ],
    },
    {
        id: 'bank_and_smithy',
        title: 'Clock Town Bank & Sword Smithy',
        badge: 'Upgrades',
        rows: [
            {
                label: 'Bank Milestones',
                detail: "Deposit 200 Rupees -> Adult's Wallet (200 max); Deposit 5,000 Rupees -> Piece of Heart.",
            },
            {
                label: 'Permanent Gilded Sword',
                detail: 'Thaw Mountain Smithy -> forge Razor Sword on Day 1 (100 Rupees) -> win Gold Dust at Goron Racetrack -> forge Gilded Sword before Night 2 ends.',
            },
        ],
    },
];
