/* Hand-written Majora's Mask reference data (names, places, timings), shared by the catalogue and the schedule. */

export const MM_TRANSFORMATION_MASKS = [
    'deku_mask',
    'goron_mask',
    'zora_mask',
    'fierce_deity_mask',
] as const;

export const MM_REGULAR_MASKS = [
    'postmans_hat',
    'all_night_mask',
    'blast_mask',
    'stone_mask',
    'great_fairys_mask',
    'keaton_mask',
    'bremen_mask',
    'bunny_hood',
    'don_geros_mask',
    'mask_of_scents',
    'romanis_mask',
    'circus_leaders_mask',
    'kafeis_mask',
    'couples_mask',
    'mask_of_truth',
    'kamaros_mask',
    'gibdo_mask',
    'garos_mask',
    'captains_hat',
    'giants_mask',
] as const;

/** Authentic 6x4 Majora's Mask Pause Menu Subscreen layout (5 Regular + 1 Transformation per row). */
export const MM_PAUSE_MASK_GRID_24 = [
    'postmans_hat',
    'all_night_mask',
    'blast_mask',
    'stone_mask',
    'great_fairys_mask',
    'deku_mask',
    'keaton_mask',
    'bremen_mask',
    'bunny_hood',
    'don_geros_mask',
    'mask_of_scents',
    'goron_mask',
    'romanis_mask',
    'circus_leaders_mask',
    'kafeis_mask',
    'couples_mask',
    'mask_of_truth',
    'zora_mask',
    'kamaros_mask',
    'gibdo_mask',
    'garos_mask',
    'captains_hat',
    'giants_mask',
    'fierce_deity_mask',
] as const;

export interface MmBossRemainsMeta {
    id: string;
    name: string;
    temple: string;
}

export const MM_BOSS_REMAINS: MmBossRemainsMeta[] = [
    { id: 'remains_odolwa', name: "Odolwa's Remains", temple: 'Woodfall' },
    { id: 'remains_goht', name: "Goht's Remains", temple: 'Snowhead' },
    { id: 'remains_gyorg', name: "Gyorg's Remains", temple: 'Great Bay' },
    { id: 'remains_twinmold', name: "Twinmold's Remains", temple: 'Stone Tower' },
];

export interface MmOwlStatueMeta {
    bit: number;
    locationId: string;
    name: string;
}

/** Compiler-verified `sOwlWarpEntrancesForMods` bit indices `0..9` (`gSaveContext + 0x46`). */
export const MM_OWL_STATUES: MmOwlStatueMeta[] = [
    { bit: 4, locationId: 'south_clock_town', name: 'Clock Town' },
    { bit: 5, locationId: 'milk_road', name: 'Milk Road' },
    { bit: 7, locationId: 'southern_swamp', name: 'Southern Swamp' },
    { bit: 6, locationId: 'woodfall', name: 'Woodfall' },
    { bit: 3, locationId: 'mountain_village', name: 'Mountain Village' },
    { bit: 2, locationId: 'snowhead', name: 'Snowhead' },
    { bit: 0, locationId: 'great_bay_coast', name: 'Great Bay Coast' },
    { bit: 1, locationId: 'zora_cape', name: 'Zora Cape' },
    { bit: 8, locationId: 'ikana_canyon', name: 'Ikana Canyon' },
    { bit: 9, locationId: 'stone_tower', name: 'Stone Tower' },
];

export interface MmGreatFairyMeta {
    id: string;
    temple: string;
    statKey?: 'fairiesWoodfall' | 'fairiesSnowhead' | 'fairiesGreatBay' | 'fairiesStoneTower';
    target: number;
    iconId: string;
    reward: string;
}

export const MM_GREAT_FAIRY_FOUNTAINS: MmGreatFairyMeta[] = [
    {
        id: 'clock_town',
        temple: 'North Clock Town',
        target: 1,
        iconId: 'great_fairys_mask',
        reward: "Magic Meter & Great Fairy's Mask",
    },
    {
        id: 'woodfall',
        temple: 'Woodfall Temple',
        statKey: 'fairiesWoodfall',
        target: 15,
        iconId: 'stray_fairy_woodfall',
        reward: 'Great Spin Attack',
    },
    {
        id: 'snowhead',
        temple: 'Snowhead Temple',
        statKey: 'fairiesSnowhead',
        target: 15,
        iconId: 'stray_fairy_snowhead',
        reward: 'Extended Magic Meter (2×)',
    },
    {
        id: 'great_bay',
        temple: 'Great Bay Temple',
        statKey: 'fairiesGreatBay',
        target: 15,
        iconId: 'stray_fairy_great_bay',
        reward: 'Double Defense (Gold Rim Hearts)',
    },
    {
        id: 'stone_tower',
        temple: 'Stone Tower Temple',
        statKey: 'fairiesStoneTower',
        target: 15,
        iconId: 'stray_fairy_stone_tower',
        reward: "Great Fairy's Sword",
    },
];

/** Normalizes an enemy/NPC/POI label into a local `actors/<slug>.webp` identifier. */

export interface MmMaskGuideEntry {
    id: string;
    name: string;
    category: 'transformation' | 'regular';
    region: string;
    timing: string;
    hint: string;
}

export const MM_MASK_GUIDE: Record<string, MmMaskGuideEntry> = {
    deku_mask: {
        id: 'deku_mask',
        name: 'Deku Mask',
        category: 'transformation',
        region: 'Clock Tower Interior',
        timing: 'Any Day',
        hint: 'Play the Song of Healing for the Happy Mask Salesman after reclaiming your Ocarina of Time.',
    },
    goron_mask: {
        id: 'goron_mask',
        name: 'Goron Mask',
        category: 'transformation',
        region: 'Goron Graveyard',
        timing: 'Any Day',
        hint: "Follow Darmani's ghost with the Lens of Truth from Mountain Village to his grave and play the Song of Healing.",
    },
    zora_mask: {
        id: 'zora_mask',
        name: 'Zora Mask',
        category: 'transformation',
        region: 'Great Bay Coast',
        timing: 'Any Day',
        hint: 'Push weak-floating Mikau ashore near the Marine Research Lab and heal his sorrow with the Song of Healing.',
    },
    fierce_deity_mask: {
        id: 'fierce_deity_mask',
        name: "Fierce Deity's Mask",
        category: 'transformation',
        region: 'The Moon',
        timing: 'Final Confrontation',
        hint: "Hand all 20 regular masks to the four Moon Children across their mini-dungeons, then speak to the child wearing Majora's Mask.",
    },
    postmans_hat: {
        id: 'postmans_hat',
        name: "Postman's Hat",
        category: 'regular',
        region: 'Post Office → East Clock Town',
        timing: 'Night 3 (6:00 PM – 6:00 AM)',
        hint: 'Give the Special Delivery to Mama to the Postman on Final Night, then follow him outside the Milk Bar after he delivers it.',
    },
    all_night_mask: {
        id: 'all_night_mask',
        name: 'All-Night Mask',
        category: 'regular',
        region: 'Curiosity Shop (West Clock Town)',
        timing: 'Night 3 (10:00 PM – 6:00 AM)',
        hint: "Save the Bomb Shop lady from Sakon on Night 1, then buy this mask at the Curiosity Shop on Final Night for 500 Rupees (Giant's Wallet).",
    },
    blast_mask: {
        id: 'blast_mask',
        name: 'Blast Mask',
        category: 'regular',
        region: 'North Clock Town',
        timing: 'Night 1 (12:00 AM – 12:30 AM)',
        hint: 'Slash Sakon with your sword (not arrows, or the Bomb Bag explodes!) when he ambushes the Old Lady at midnight.',
    },
    stone_mask: {
        id: 'stone_mask',
        name: 'Stone Mask',
        category: 'regular',
        region: "Road to Ikana (or Pirates' Fortress)",
        timing: 'Any Day',
        hint: 'Use the Lens of Truth to spot invisible soldier Shiro inside the ring of stones on Road to Ikana and give him a Red or Blue Potion.',
    },
    great_fairys_mask: {
        id: 'great_fairys_mask',
        name: "Great Fairy's Mask",
        category: 'regular',
        region: 'North Clock Town Fairy Fountain',
        timing: 'Any Day (Human Form)',
        hint: 'Return the stray fairy (Laundry Pool by day, East Clock Town by night) to the Fairy Fountain while in Human Link form.',
    },
    keaton_mask: {
        id: 'keaton_mask',
        name: 'Keaton Mask',
        category: 'regular',
        region: 'Curiosity Backroom (Laundry Pool)',
        timing: 'Day 3 (1:00 PM – 10:00 PM)',
        hint: "Complete Anju & Kafei steps through Day 2, then speak to the Curiosity Shop owner in Kafei's Laundry Pool hideout on Final Day.",
    },
    bremen_mask: {
        id: 'bremen_mask',
        name: 'Bremen Mask',
        category: 'regular',
        region: 'Laundry Pool',
        timing: 'Night 1 or Night 2 (6:00 PM – 6:00 AM)',
        hint: 'Listen to Guru-Guru playing his phonograph at the Laundry Pool in Human form.',
    },
    bunny_hood: {
        id: 'bunny_hood',
        name: 'Bunny Hood',
        category: 'regular',
        region: 'Cucco Shack (Romani Ranch)',
        timing: 'Day 1–3 (6:00 AM – 8:00 PM)',
        hint: 'March all 10 baby chicks around the pen using the Bremen Mask so they grow into roosters.',
    },
    don_geros_mask: {
        id: 'don_geros_mask',
        name: "Don Gero's Mask",
        category: 'regular',
        region: 'Mountain Village',
        timing: 'Any Day (Requires Goron Mask)',
        hint: 'Light all torches in Goron Shrine to spin the chandelier and knock loose a Rock Sirloin, then toss it up to the shivering Goron on the ledge.',
    },
    mask_of_scents: {
        id: 'mask_of_scents',
        name: 'Mask of Scents',
        category: 'regular',
        region: 'Deku Shrine (Deku Palace)',
        timing: 'After Woodfall Temple',
        hint: 'Return the Deku Princess to Deku Palace, then hop across the lily pads to race the Deku Butler through the Deku Shrine (Bunny Hood helps!).',
    },
    romanis_mask: {
        id: 'romanis_mask',
        name: "Romani's Mask",
        category: 'regular',
        region: 'Romani Ranch → Milk Road',
        timing: 'Night 1 (2:30 AM) + Night 2 (6:00 PM)',
        hint: "Defend Romani's barn from ghosts on Night 1, then ride shotgun on Cremia's wagon at 6:00 PM on Night 2 and fend off the Gorman bandits.",
    },
    circus_leaders_mask: {
        id: 'circus_leaders_mask',
        name: "Troupe Leader's Mask",
        category: 'regular',
        region: 'Milk Bar (East Clock Town)',
        timing: 'Night 1 or Night 2 (10:00 PM – 5:00 AM)',
        hint: "Enter Milk Bar with Romani's Mask and perform Toto's sound check across Human, Deku, Goron, and Zora forms.",
    },
    kafeis_mask: {
        id: 'kafeis_mask',
        name: "Kafei's Mask",
        category: 'regular',
        region: "Mayor's Residence (East Clock Town)",
        timing: 'Day 1 or Day 2 (10:00 AM – 8:00 PM)',
        hint: 'Speak to Madame Aroma in the right-hand drawing room and agree to help locate her missing son Kafei.',
    },
    couples_mask: {
        id: 'couples_mask',
        name: "Couple's Mask",
        category: 'regular',
        region: 'Stock Pot Inn (Upstairs Employee Room)',
        timing: 'Night 3 (4:30 AM – 6:00 AM)',
        hint: "Complete the full 3-day Anju & Kafei questline through Sakon's Hideout in Ikana Canyon, then wait with Anju until Kafei arrives before dawn.",
    },
    mask_of_truth: {
        id: 'mask_of_truth',
        name: 'Mask of Truth',
        category: 'regular',
        region: 'Swamp Spider House',
        timing: 'Any Day',
        hint: "Collect all 30 Gold Skulltula Spirits inside the Swamp Spider House to break the wealthy man's curse at the entrance.",
    },
    kamaros_mask: {
        id: 'kamaros_mask',
        name: "Kamaro's Mask",
        category: 'regular',
        region: 'Termina Field (North)',
        timing: 'Night 1 or Night 2 (12:00 AM – 6:00 AM)',
        hint: 'Leap onto the tall mushroom-shaped rock outside North Clock Town after midnight and play the Song of Healing for dancing ghost Kamaro.',
    },
    gibdo_mask: {
        id: 'gibdo_mask',
        name: 'Gibdo Mask',
        category: 'regular',
        region: 'Music Box House (Ikana Canyon)',
        timing: 'After Song of Storms',
        hint: "Play the Song of Storms inside Sharp's cave to restore the river and start the Music Box House, sneak inside when Pamela leaves, and play Song of Healing for her father.",
    },
    garos_mask: {
        id: 'garos_mask',
        name: "Garo's Mask",
        category: 'regular',
        region: 'Gorman Track (Milk Road)',
        timing: 'Day 1–3 (6:00 AM – 6:00 PM)',
        hint: 'Summon Epona and speak to the Gorman Bros. while mounted to win their 50-Rupee horse race.',
    },
    captains_hat: {
        id: 'captains_hat',
        name: "Captain's Hat",
        category: 'regular',
        region: 'Ikana Graveyard',
        timing: 'Any Day (Requires Sonata of Awakening)',
        hint: 'Play Sonata of Awakening for sleeping giant skeleton Captain Keeta, stun him with arrows during the chase, and defeat him before he reaches the bridge.',
    },
    giants_mask: {
        id: 'giants_mask',
        name: "Giant's Mask",
        category: 'regular',
        region: 'Inverted Stone Tower Temple',
        timing: 'Dungeon Eyegore Miniboss',
        hint: "Defeat the armored Eyegore guarding the bridge before Twinmold's boss door inside Inverted Stone Tower Temple.",
    },
};
