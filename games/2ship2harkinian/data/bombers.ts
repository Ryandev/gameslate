/* Hand-written Majora's Mask reference data (names, places, timings), shared by the catalogue and the schedule. */

export type MmCyclePhase = 'day_1' | 'night_1' | 'day_2' | 'night_2' | 'day_3' | 'night_3';

export interface MmScheduleEntry {
    id: string;
    title: string;
    phases: MmCyclePhase[];
    timeLabel: string;
    /** Inclusive start minute in [0..1439] where 0 = 12:00 AM, 360 = 6:00 AM, 1080 = 6:00 PM */
    startMin: number;
    /** End minute in [0..1440]; if < startMin, wraps across midnight */
    endMin: number;
    locationId: string;
    locationLabel: string;
    npcLabel?: string;
    rewardLabel: string;
    summary: string;
    completedByItems: string[];
}

export type MmTimingStatus =
    'active_now' | 'upcoming' | 'active_phase' | 'tonight' | 'passed' | 'other_day';

export interface EvaluatedMmScheduleEntry extends MmScheduleEntry {
    obtained: boolean;
    isHere: boolean;
    timingStatus: MmTimingStatus;
}

export const MM_BOMBER_SCHEDULE: MmScheduleEntry[] = [
    {
        id: 'kafeis_mask_aroma',
        title: "Madame Aroma — Kafei's Mask",
        phases: ['day_1', 'day_2'],
        timeLabel: '10:00 AM – 8:00 PM',
        startMin: 600,
        endMin: 1200,
        locationId: 'mayors_residence',
        locationLabel: "Mayor's Residence (East Clock Town)",
        npcLabel: 'Madame Aroma',
        rewardLabel: "Kafei's Mask",
        summary: 'Speak to Madame Aroma in the right-hand drawing room to start the Kafei search.',
        completedByItems: ['kafeis_mask', 'couples_mask'],
    },
    {
        id: 'anju_inn_key',
        title: 'Anju\'s Inn Reservation ("Kafei")',
        phases: ['day_1'],
        timeLabel: '1:50 PM – 4:10 PM',
        startMin: 830,
        endMin: 970,
        locationId: 'stock_pot_inn',
        locationLabel: 'Stock Pot Inn',
        npcLabel: 'Anju',
        rewardLabel: 'Room Key',
        summary:
            "Wait for the Postman to deliver Kafei's letter, then claim a reservation as Human Link before Goron Link arrives.",
        completedByItems: ['room_key', 'couples_mask'],
    },
    {
        id: 'anju_kafei_talk',
        title: "Anju's Request (Wear Kafei's Mask)",
        phases: ['day_1'],
        timeLabel: '2:15 PM – 8:00 PM',
        startMin: 855,
        endMin: 1200,
        locationId: 'stock_pot_inn',
        locationLabel: 'Stock Pot Inn',
        npcLabel: 'Anju',
        rewardLabel: 'Midnight Meeting',
        summary:
            "Speak to Anju wearing Kafei's Mask so she asks to meet in the Inn kitchen at 11:30 PM.",
        completedByItems: ['letter_to_kafei', 'pendant_of_memories', 'couples_mask'],
    },
    {
        id: 'romani_practice',
        title: "Romani's Balloon Practice & Epona",
        phases: ['day_1'],
        timeLabel: '6:00 AM – 6:00 PM',
        startMin: 360,
        endMin: 1080,
        locationId: 'romani_ranch',
        locationLabel: 'Romani Ranch',
        npcLabel: 'Romani',
        rewardLabel: "Epona's Song",
        summary:
            'Clear the Milk Road boulder with a Powder Keg on Day 1 and agree to help defend the barn at 2:30 AM.',
        completedByItems: ['romanis_mask'],
    },
    {
        id: 'anju_midnight_letter',
        title: "Anju's Kitchen Meeting",
        phases: ['night_1'],
        timeLabel: '11:30 PM – 6:00 AM',
        startMin: 1410,
        endMin: 360,
        locationId: 'stock_pot_inn',
        locationLabel: 'Stock Pot Inn Kitchen',
        npcLabel: 'Anju',
        rewardLabel: 'Letter to Kafei',
        summary:
            'Meet Anju in the downstairs kitchen (enter via Room Key or upstairs Deku Flower) and mail the letter before Day 2 afternoon.',
        completedByItems: ['letter_to_kafei', 'pendant_of_memories', 'couples_mask'],
    },
    {
        id: 'sakon_robbery',
        title: "Stop Sakon's Bomb Bag Robbery",
        phases: ['night_1'],
        timeLabel: '12:00 AM – 12:30 AM',
        startMin: 0,
        endMin: 30,
        locationId: 'north_clock_town',
        locationLabel: 'North Clock Town',
        npcLabel: 'Sakon',
        rewardLabel: 'Blast Mask',
        summary:
            "Slash Sakon with your sword (not arrows!) to save the Old Lady's luggage. Note: stopping him skips Kafei's quest for this cycle.",
        completedByItems: ['blast_mask'],
    },
    {
        id: 'romani_aliens',
        title: 'Defend the Barn Against "Them"',
        phases: ['night_1'],
        timeLabel: '2:30 AM – 5:15 AM',
        startMin: 150,
        endMin: 315,
        locationId: 'romani_ranch',
        locationLabel: 'Romani Ranch',
        npcLabel: 'Romani',
        rewardLabel: 'Milk Bottle',
        summary:
            "Use Inverted Song of Time + Bow (or Epona) to keep ghosts out of the barn until dawn; unlocks Cremia's Night 2 escort.",
        completedByItems: ['romanis_mask'],
    },
    {
        id: 'kamaro_dance',
        title: "Kamaro's Midnight Dance",
        phases: ['night_1', 'night_2'],
        timeLabel: '12:00 AM – 6:00 AM',
        startMin: 0,
        endMin: 360,
        locationId: 'termina_field',
        locationLabel: 'Termina Field (North)',
        npcLabel: 'Kamaro',
        rewardLabel: "Kamaro's Mask",
        summary:
            'Jump onto the tall mushroom rock outside North Clock Town after midnight and play the Song of Healing.',
        completedByItems: ['kamaros_mask'],
    },
    {
        id: 'guru_guru_laundry',
        title: "Guru-Guru's Confession",
        phases: ['night_1', 'night_2'],
        timeLabel: '6:00 PM – 6:00 AM',
        startMin: 1080,
        endMin: 360,
        locationId: 'laundry_pool',
        locationLabel: 'Laundry Pool',
        npcLabel: 'Guru-Guru',
        rewardLabel: 'Bremen Mask',
        summary: "Listen to Guru-Guru's story by the water in Human form.",
        completedByItems: ['bremen_mask'],
    },
    {
        id: 'cucco_shack_grog',
        title: "March Grog's Chicks to Adulthood",
        phases: ['day_1', 'day_2', 'day_3'],
        timeLabel: '6:00 AM – 8:00 PM',
        startMin: 360,
        endMin: 1200,
        locationId: 'cucco_shack',
        locationLabel: 'Cucco Shack (Romani Ranch)',
        npcLabel: 'Grog',
        rewardLabel: 'Bunny Hood',
        summary:
            'March all 10 chicks in a line using the Bremen Mask before the Shack closes at 8:00 PM.',
        completedByItems: ['bunny_hood'],
    },
    {
        id: 'gorman_horse_race',
        title: 'Gorman Bros. Epona Race',
        phases: ['day_1', 'day_2', 'day_3'],
        timeLabel: '6:00 AM – 6:00 PM',
        startMin: 360,
        endMin: 1080,
        locationId: 'gorman_track',
        locationLabel: 'Gorman Track (Milk Road)',
        npcLabel: 'Gorman Bros.',
        rewardLabel: "Garo's Mask",
        summary: 'Speak to the Gorman Bros. while riding Epona and win the 50-Rupee race.',
        completedByItems: ['garos_mask'],
    },
    {
        id: 'mountain_smithy_gilded',
        title: 'Mountain Smithy — Razor & Gilded Sword',
        phases: ['day_1', 'day_2'],
        timeLabel: 'Drop off before Night 2 ends',
        startMin: 360,
        endMin: 1439,
        locationId: 'mountain_smithy',
        locationLabel: 'Mountain Smithy',
        npcLabel: 'Zubora',
        rewardLabel: 'Gilded Sword',
        summary:
            'Thaw the hearth, forge Razor Sword on Day 1 (100 Rupees), win Gold Dust in Goron Races, and forge Gilded Sword on Day 2.',
        completedByItems: ['gilded_sword'],
    },
    {
        id: 'kafei_pendant_day2',
        title: "Kafei's Hideout — Pendant of Memories",
        phases: ['day_2'],
        timeLabel: '3:10 PM – 10:00 PM',
        startMin: 910,
        endMin: 1320,
        locationId: 'laundry_pool',
        locationLabel: 'Curiosity Backroom (Laundry Pool)',
        npcLabel: 'Kafei',
        rewardLabel: 'Pendant of Memories',
        summary:
            'After the Postman delivers your letter to Kafei around 3:10 PM, enter the unlocked Laundry Pool door and deliver the Pendant to Anju.',
        completedByItems: ['pendant_of_memories', 'couples_mask'],
    },
    {
        id: 'cremia_milk_escort',
        title: "Cremia's Milk Run Escort",
        phases: ['night_2'],
        timeLabel: '6:00 PM – 7:00 PM',
        startMin: 1080,
        endMin: 1140,
        locationId: 'romani_ranch',
        locationLabel: 'Romani Ranch',
        npcLabel: 'Cremia',
        rewardLabel: "Romani's Mask",
        summary:
            "Board Cremia's wagon at 6:00 PM (requires defending the barn on Night 1) and repel the two bandits with your Bow.",
        completedByItems: ['romanis_mask'],
    },
    {
        id: 'milk_bar_gorman_troupe',
        title: 'Milk Bar — Sound Check & Troupe Leader',
        phases: ['night_1', 'night_2'],
        timeLabel: '10:00 PM – 5:00 AM',
        startMin: 1320,
        endMin: 300,
        locationId: 'milk_bar',
        locationLabel: 'Milk Bar (East Clock Town)',
        npcLabel: 'Toto',
        rewardLabel: "Troupe Leader's Mask",
        summary:
            "Enter with Romani's Mask after 10:00 PM and play the four-form ballad on Toto's stage to move Gorman to tears.",
        completedByItems: ['circus_leaders_mask'],
    },
    {
        id: 'day3_curiosity_and_sakon',
        title: "Final Day — Curiosity Backroom & Sakon's Hideout",
        phases: ['day_3', 'night_3'],
        timeLabel: '1:00 PM Backroom · 6:00 PM Ikana · 4:30 AM Inn',
        startMin: 780,
        endMin: 360,
        locationId: 'sakons_hideout',
        locationLabel: 'Laundry Pool → Ikana Canyon → Stock Pot Inn',
        npcLabel: 'Kafei',
        rewardLabel: "Couple's Mask & Postman's Hat",
        summary:
            "Get Keaton Mask + Express Mail at 1:00 PM (deliver to Postman or Madame Aroma), help Kafei inside Sakon's Hideout at 6:00 PM, then reunite at the Inn at 4:30 AM.",
        completedByItems: ['couples_mask'],
    },
];
