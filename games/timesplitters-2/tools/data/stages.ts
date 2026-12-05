/*
 * TimeSplitters 2 Story stage tables: objective/portal pins (from TimeSplitters2.exe STORY_SETUPS
 * + ob_tbl), the per-mission floor bands by section median Y in metres, mission objectives and
 * the arcade/frontend locations.
 */

export interface StoryPin {
    id: string;
    label: string;
    world: readonly [number, number, number];
    kind: 'objective' | 'exit' | 'poi';
    requiresObjective: string;
}

export interface FloorSplit {
    slug: string;
    name: string;
    yLo: number;
    yHi: number;
}

export interface Objective {
    id: string;
    label: string;
    minDifficulty?: string;
    difficulties?: string[];
}

export interface StoryMission {
    levelId: number;
    locationId: string;
    name: string;
    act: string;
    objectives: Objective[];
}

export interface ArcadeLocation {
    locationId: string;
    name: string;
    act: string;
}

export const STORY_PINS: ReadonlyMap<number, readonly StoryPin[]> = new Map<number, StoryPin[]>([
    [
        35,
        [
            {
                id: 'dish_ant',
                label: 'Comms Dish',
                world: [4.3, 9.0, -8.8],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'dish_ctrl',
                label: 'Dish Control Room',
                world: [12.1, 14.8, 35.9],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'cab_1',
                label: 'Filing Cabinet',
                world: [-7.7, 0.0, -8.5],
                kind: 'objective',
                requiresObjective: 'obj_6',
            },
            {
                id: 'cab_2',
                label: 'Filing Cabinet',
                world: [-12.4, 0.0, 1.7],
                kind: 'objective',
                requiresObjective: 'obj_6',
            },
            {
                id: 'cab_3',
                label: 'Filing Cabinet',
                world: [92.1, -4.2, -0.9],
                kind: 'objective',
                requiresObjective: 'obj_6',
            },
            {
                id: 'cab_4',
                label: 'Filing Cabinets (×2)',
                world: [86.4, -4.2, -13.7],
                kind: 'objective',
                requiresObjective: 'obj_6',
            },
            {
                id: 'bio_cage',
                label: 'Bio-Hazard & Time Crystal',
                world: [99.8, -22.2, -5.6],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'turbines',
                label: 'Power Turbines',
                world: [91.6, -11.4, -3.5],
                kind: 'objective',
                requiresObjective: 'obj_3',
            },
            {
                id: 'bio_lab',
                label: 'Mutant Bio-Lab',
                world: [106.9, -12.7, 67.4],
                kind: 'objective',
                requiresObjective: 'obj_7',
            },
            {
                id: 'dam_portal',
                label: 'Dam Crest Gunship & Portal',
                world: [80.9, 28.5, 40.1],
                kind: 'exit',
                requiresObjective: 'obj_9',
            },
        ],
    ],
    [
        20,
        [
            {
                id: 'barrel_1',
                label: 'Whisky Barrel',
                world: [22.3, 0.0, -8.6],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'barrel_2',
                label: 'Whisky Barrel',
                world: [15.4, 0.0, 2.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'barrel_3',
                label: 'Whisky Barrel',
                world: [48.6, 0.0, -49.0],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'barrel_4',
                label: 'Whisky Barrel',
                world: [55.4, 0.0, -81.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'phone_1',
                label: 'Street Payphone',
                world: [-2.2, 0.2, -22.8],
                kind: 'objective',
                requiresObjective: 'obj_4',
            },
            {
                id: 'phone_2',
                label: 'Alley Payphone',
                world: [56.9, 0.2, -99.0],
                kind: 'objective',
                requiresObjective: 'obj_4',
            },
            {
                id: 'marco_wh',
                label: "Marco's Hideout",
                world: [41.5, 0.0, -46.8],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'big_tony',
                label: "Big Tony's Ballroom",
                world: [48.9, 18.8, -86.4],
                kind: 'objective',
                requiresObjective: 'obj_7',
            },
            {
                id: 'chi_portal',
                label: 'Time Portal',
                world: [45.5, 28.1, -47.3],
                kind: 'exit',
                requiresObjective: 'obj_10',
            },
        ],
    ],
    [
        34,
        [
            {
                id: 'cell_1',
                label: 'Maiden Cell',
                world: [-25.2, -3.1, 32.3],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'cell_2',
                label: 'Maiden Cell',
                world: [-12.5, -3.1, 30.1],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'crypt_cell',
                label: 'Catacombs',
                world: [33.5, -23.5, 70.7],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'nave_daemon',
                label: 'Cathedral Nave (Daemon)',
                world: [9.1, 0.9, 31.2],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'belfry',
                label: 'Belfry & Roof Portal',
                world: [-42.9, 18.1, 30.8],
                kind: 'exit',
                requiresObjective: 'obj_5',
            },
        ],
    ],
    [
        40,
        [
            {
                id: 'crashed_ufo',
                label: 'Crashed UFO',
                world: [-61.7, -2.9, 83.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'iris_door',
                label: 'UFO Base Entrance',
                world: [-59.6, -4.2, 119.4],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'ufo_hangar',
                label: 'UFO Hangar Turret',
                world: [-59.1, -7.0, 99.8],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'px_portal',
                label: 'Laser Gate & Portal',
                world: [22.2, -12.4, 168.0],
                kind: 'exit',
                requiresObjective: 'obj_4',
            },
        ],
    ],
    [
        38,
        [
            {
                id: 'subway_ent',
                label: 'Subway & Lab Access',
                world: [-11.0, 0.3, 56.8],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'hacker_laptop',
                label: "Hacker's Laptop",
                world: [13.1, -3.8, 46.9],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'lab_monitors',
                label: 'Research Displays',
                world: [23.1, -4.5, 21.1],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'ts_machine',
                label: 'TimeSplitter Machine',
                world: [-12.0, -1.3, 71.9],
                kind: 'objective',
                requiresObjective: 'obj_4',
            },
            {
                id: 'police_srv',
                label: 'Police Precinct Server',
                world: [5.0, -0.8, 75.3],
                kind: 'objective',
                requiresObjective: 'obj_3',
            },
        ],
    ],
    [
        32,
        [
            {
                id: 'jail_cell',
                label: "Ramona's Jail Cell",
                world: [-102.2, 0.5, -49.0],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'poster_1',
                label: 'Wanted Poster',
                world: [-127.7, 1.5, -77.7],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'poster_2',
                label: 'Wanted Poster',
                world: [-97.1, 1.4, -63.0],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'poster_3',
                label: 'Wanted Poster',
                world: [-113.1, 1.0, -41.2],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'poster_4',
                label: 'Wanted Poster',
                world: [-66.1, 1.0, -92.0],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'poster_5',
                label: 'Wanted Poster',
                world: [-86.1, 4.0, -81.6],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'barn_water',
                label: 'Barn Water Barrels',
                world: [-73.9, 6.8, -77.2],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'mine_colonel',
                label: 'Mine Cavern (Colonel)',
                world: [32.4, 3.1, -14.0],
                kind: 'objective',
                requiresObjective: 'obj_3',
            },
            {
                id: 'west_portal',
                label: 'Time Portal',
                world: [-123.5, 1.4, -38.9],
                kind: 'exit',
                requiresObjective: 'obj_6',
            },
        ],
    ],
    [
        31,
        [
            {
                id: 'bomb_1',
                label: 'Time Bomb 1',
                world: [-120.4, -22.5, -124.3],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'bomb_2',
                label: 'Time Bomb 2',
                world: [-97.6, -22.5, -73.7],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'bomb_3',
                label: 'Time Bomb 3',
                world: [8.2, -13.5, -96.0],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'bomb_4',
                label: 'Time Bomb 4',
                world: [-35.8, -14.4, -19.5],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'reactor_1',
                label: 'Reactor Switch A',
                world: [66.6, -13.5, -79.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'reactor_2',
                label: 'Reactor Switch B',
                world: [87.5, -13.5, -67.9],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'reactor_3',
                label: 'Reactor Switch C',
                world: [73.5, -13.5, -53.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'khallos_bay',
                label: 'Khallos & Bomb Bay',
                world: [-28.0, -14.2, -18.9],
                kind: 'objective',
                requiresObjective: 'obj_5',
            },
        ],
    ],
    [
        48,
        [
            {
                id: 'courtyard_cogs',
                label: 'Totem Courtyard Levers',
                world: [69.3, -2.9, -50.1],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'falls_crank',
                label: 'Waterfall Crank',
                world: [83.8, 10.8, 35.5],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'aztec_crystal',
                label: 'Time Crystal',
                world: [67.2, -3.5, -74.5],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'golem_sanctum',
                label: 'Golem Sanctum',
                world: [101.2, -28.5, -56.7],
                kind: 'objective',
                requiresObjective: 'obj_3',
            },
            {
                id: 'aztec_portal',
                label: 'Time Portal',
                world: [48.8, 10.0, 31.0],
                kind: 'exit',
                requiresObjective: 'obj_2',
            },
        ],
    ],
    [
        41,
        [
            {
                id: 'bridge_sw',
                label: 'Processing Bridge Switch',
                world: [-6.4, 1.2, 37.4],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'node_1',
                label: 'Energy Node',
                world: [-16.0, 0.0, 113.6],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'node_2',
                label: 'Energy Node',
                world: [-20.3, 9.9, 113.4],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'node_3',
                label: 'Energy Node',
                world: [-46.0, 4.4, 142.6],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'node_4',
                label: 'Energy Node',
                world: [-47.8, 1.5, 152.8],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'node_5',
                label: 'Energy Node (Core)',
                world: [-112.5, -7.1, 172.1],
                kind: 'objective',
                requiresObjective: 'obj_2',
            },
            {
                id: 'machinist',
                label: 'The Machinist Core',
                world: [-138.5, 2.0, 34.2],
                kind: 'objective',
                requiresObjective: 'obj_6',
            },
            {
                id: 'rf_portal',
                label: 'Time Portal',
                world: [-108.8, 0.4, 181.8],
                kind: 'exit',
                requiresObjective: 'obj_5',
            },
        ],
    ],
    [
        39,
        [
            {
                id: 'destruct_1',
                label: 'Self-Destruct Console 1',
                world: [-20.3, 91.1, 13.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'destruct_2',
                label: 'Self-Destruct Console 2',
                world: [-16.7, 90.2, -17.1],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'destruct_3',
                label: 'Self-Destruct Console 3',
                world: [17.6, 85.5, 16.2],
                kind: 'objective',
                requiresObjective: 'obj_0',
            },
            {
                id: 'turret_w',
                label: 'West Defense Turret',
                world: [22.6, 60.9, -39.3],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'turret_e',
                label: 'East Defense Turret',
                world: [22.7, 60.9, 39.2],
                kind: 'objective',
                requiresObjective: 'obj_1',
            },
            {
                id: 'airlock_sw',
                label: 'Airlock Switch',
                world: [10.9, 62.2, 49.8],
                kind: 'poi',
                requiresObjective: 'obj_2',
            },
            {
                id: 'escape_ship',
                label: 'Escape Hangar Ship',
                world: [-0.1, 0.0, -0.2],
                kind: 'exit',
                requiresObjective: 'obj_2',
            },
        ],
    ],
]);

export const FLOOR_SPLITS: ReadonlyMap<number, readonly FloorSplit[]> = new Map<
    number,
    FloorSplit[]
>([
    [
        35,
        [
            { slug: 'siberia-upper', name: 'Dam Crest & Heliport', yLo: 24.0, yHi: 90.0 },
            { slug: 'siberia-main', name: 'Main Compound, Dish & Tunnels', yLo: -3.0, yHi: 24.0 },
            {
                slug: 'siberia-lower',
                name: 'Underground Bio-Lab & Dig Site',
                yLo: -80.0,
                yHi: -3.0,
            },
        ],
    ],
    [
        20,
        [
            {
                slug: 'chicago-upper',
                name: 'Sunrise Nightclub & Upper Tenements',
                yLo: 5.5,
                yHi: 50.0,
            },
            {
                slug: 'chicago-streets',
                name: 'Downtown Streets, Docks & Speakeasy',
                yLo: -15.0,
                yHi: 5.5,
            },
        ],
    ],
    [
        34,
        [
            { slug: 'notre_dame-roof', name: 'Belfry & Cathedral Roof', yLo: 9.5, yHi: 50.0 },
            { slug: 'notre_dame-nave', name: 'Cathedral Nave & Galleries', yLo: -8.5, yHi: 9.5 },
            {
                slug: 'notre_dame-crypt',
                name: 'Catacombs & Underground Crypts',
                yLo: -45.0,
                yHi: -8.5,
            },
        ],
    ],
    [
        40,
        [
            { slug: 'planet_x-surface', name: 'Canyon Crash Site & Beach', yLo: -4.5, yHi: 40.0 },
            {
                slug: 'planet_x-base',
                name: 'Underground UFO Base & Caverns',
                yLo: -50.0,
                yHi: -4.5,
            },
        ],
    ],
    [
        38,
        [
            {
                slug: 'neotokyo-streets',
                name: 'City Streets & Police Precinct',
                yLo: -0.8,
                yHi: 25.0,
            },
            {
                slug: 'neotokyo-lab',
                name: 'Subway & TimeSplitter Research Lab',
                yLo: -20.0,
                yHi: -0.8,
            },
        ],
    ],
    [
        32,
        [{ slug: 'wild_west-main', name: 'Main Street, Jail, Barn & Mine', yLo: -25.0, yHi: 25.0 }],
    ],
    [
        31,
        [
            {
                slug: 'atom_smasher-upper',
                name: 'Bunkers, Control Rooms & Train Bay',
                yLo: -13.0,
                yHi: 15.0,
            },
            {
                slug: 'atom_smasher-core',
                name: 'Lower Reactor Core & Bomb Silos',
                yLo: -40.0,
                yHi: -13.0,
            },
        ],
    ],
    [
        48,
        [
            {
                slug: 'aztec_ruins-jungle',
                name: 'Jungle Courtyards & Pyramid Exterior',
                yLo: -18.0,
                yHi: 50.0,
            },
            {
                slug: 'aztec_ruins-temple',
                name: 'Lost Temple Sanctum & Golem Chambers',
                yLo: -70.0,
                yHi: -18.0,
            },
        ],
    ],
    [
        41,
        [
            {
                slug: 'robot_factory-upper',
                name: 'Upper Catwalks & Energy Nodes',
                yLo: 3.5,
                yHi: 40.0,
            },
            {
                slug: 'robot_factory-core',
                name: 'Inner Processing & Machinist Core',
                yLo: -20.0,
                yHi: 3.5,
            },
        ],
    ],
    [
        39,
        [
            {
                slug: 'space_station-bridge',
                name: 'Command Bridge & Self-Destruct Core',
                yLo: 70.0,
                yHi: 130.0,
            },
            {
                slug: 'space_station-decks',
                name: 'Mid Decks & Defense Turrets',
                yLo: 35.0,
                yHi: 70.0,
            },
            {
                slug: 'space_station-hangar',
                name: 'Lower Escape Hangar & Dock',
                yLo: -10.0,
                yHi: 35.0,
            },
        ],
    ],
]);

export const STORY_MISSIONS: readonly StoryMission[] = [
    {
        levelId: 35,
        locationId: 'siberia',
        name: 'Oblask Dam, Siberia',
        act: '1990 · Mission 1',
        objectives: [
            { id: 'obj_0', label: 'Deactivate the communications dish' },
            { id: 'obj_1', label: 'Investigate the secret digging site' },
            { id: 'obj_2', label: 'Destroy the bio-hazard container at the digging site' },
            { id: 'obj_3', label: 'Restore power', minDifficulty: 'normal' },
            { id: 'obj_4', label: 'Access the top of the dam', minDifficulty: 'normal' },
            { id: 'obj_5', label: 'Eliminate the gunship', minDifficulty: 'normal' },
            { id: 'obj_6', label: 'Burn all evidence in the filing cabinets' },
            { id: 'obj_7', label: "Don't allow any mutants to survive", minDifficulty: 'normal' },
            { id: 'obj_8', label: 'Retrieve the Time Crystal' },
            { id: 'obj_9', label: 'Escape through the time portal' },
        ],
    },
    {
        levelId: 20,
        locationId: 'chicago',
        name: 'Downtown Chicago',
        act: '1932 · Mission 2',
        objectives: [
            { id: 'obj_0', label: 'Drain the whisky barrels' },
            { id: 'obj_1', label: 'Rendezvous with your informant' },
            { id: 'obj_2', label: 'Protect Marco as he returns to his hideout' },
            { id: 'obj_3', label: 'Obtain the Nightclub pass card' },
            { id: 'obj_4', label: 'Stop the informant making the call' },
            { id: 'obj_5', label: 'Gain access to the Sunrise Nightclub', difficulties: [] },
            { id: 'obj_6', label: "Prevent Tony's brother from escaping" },
            { id: 'obj_7', label: 'Eliminate Big Tony' },
            { id: 'obj_8', label: 'Retrieve the Time Crystal' },
            { id: 'obj_9', label: 'Minimize civilian casualties', minDifficulty: 'normal' },
            { id: 'obj_10', label: 'Escape through the time portal' },
        ],
    },
    {
        levelId: 34,
        locationId: 'notre_dame',
        name: 'Notre Dame Cathedral',
        act: '1895 · Mission 3',
        objectives: [
            { id: 'obj_0', label: 'Rescue the maidens' },
            { id: 'obj_1', label: 'Help the hunchback escape with the maiden' },
            { id: 'obj_2', label: 'Fight off the Portal Daemon' },
            { id: 'obj_3', label: 'Make your way to the roof to escape Notre Dame' },
            { id: 'obj_4', label: 'Retrieve the Time Crystal' },
            { id: 'obj_5', label: 'Escape through the time portal' },
            { id: 'obj_6', label: 'Eliminate Jacque de la Morte' },
        ],
    },
    {
        levelId: 40,
        locationId: 'planet_x',
        name: 'Return to Planet X',
        act: '2280 · Mission 4',
        objectives: [
            { id: 'obj_0', label: 'Locate the crashed UFO' },
            { id: 'obj_1', label: 'Shoot down the escaping UFOs', minDifficulty: 'normal' },
            { id: 'obj_2', label: 'Find the UFO base', minDifficulty: 'normal' },
            { id: 'obj_3', label: 'Retrieve the Time Crystal' },
            { id: 'obj_4', label: 'Escape through the time portal' },
            { id: 'obj_5', label: 'Repel the beach attack' },
            { id: 'obj_6', label: 'Fight off the raid on the crashed UFO' },
        ],
    },
    {
        levelId: 38,
        locationId: 'neotokyo',
        name: 'NeoTokyo',
        act: '2019 · Mission 5',
        objectives: [
            { id: 'obj_0', label: 'Follow the hacker to the research area' },
            { id: 'obj_1', label: "Obtain the hacker's password" },
            {
                id: 'obj_2',
                label: 'Gather evidence of TimeSplitter research',
                minDifficulty: 'normal',
            },
            {
                id: 'obj_3',
                label: 'Upload the evidence to the local police server',
                minDifficulty: 'normal',
            },
            { id: 'obj_4', label: 'Deactivate the TimeSplitter machine' },
            {
                id: 'obj_5',
                label: 'Eliminate the gang leader before she escapes',
                difficulties: ['easy'],
            },
            { id: 'obj_6', label: 'Escape through the time portal' },
            { id: 'obj_7', label: 'Retrieve the Time Crystal' },
            { id: 'obj_8', label: 'Minimize civilian casualties', minDifficulty: 'normal' },
        ],
    },
    {
        levelId: 32,
        locationId: 'wild_west',
        name: 'Wild West',
        act: '1853 · Mission 6',
        objectives: [
            { id: 'obj_0', label: 'Rescue Ramona from jail' },
            { id: 'obj_1', label: "Destroy the wanted posters to clear Ramona's name" },
            { id: 'obj_2', label: 'Put out the fire in the barn and rescue the girl' },
            { id: 'obj_3', label: 'Eliminate the Colonel' },
            {
                id: 'obj_4',
                label: "Fight off the Colonel's troops until he surrenders",
                difficulties: [],
            },
            { id: 'obj_5', label: 'Retrieve the Time Crystal' },
            { id: 'obj_6', label: 'Escape through the time portal' },
        ],
    },
    {
        levelId: 31,
        locationId: 'atom_smasher',
        name: 'AtomSmasher',
        act: '1972 · Mission 7',
        objectives: [
            { id: 'obj_0', label: 'Activate the reactor' },
            { id: 'obj_1', label: 'Defuse the bombs' },
            { id: 'obj_2', label: 'Retrieve the Time Crystal' },
            { id: 'obj_3', label: 'Escape through the time portal' },
            { id: 'obj_4', label: 'Minimize scientist casualties' },
            { id: 'obj_5', label: 'Eliminate Khallos' },
        ],
    },
    {
        levelId: 48,
        locationId: 'aztec_ruins',
        name: 'Aztec Ruins',
        act: '1920 · Mission 8',
        objectives: [
            { id: 'obj_0', label: 'Find the lost temple' },
            { id: 'obj_1', label: 'Retrieve the Time Crystal' },
            { id: 'obj_2', label: 'Escape through the time portal' },
            { id: 'obj_3', label: 'Defeat the golems' },
        ],
    },
    {
        levelId: 41,
        locationId: 'robot_factory',
        name: 'Robot Factory',
        act: '2315 · Mission 9',
        objectives: [
            { id: 'obj_0', label: 'Gain access to the inner processing area' },
            { id: 'obj_1', label: 'Locate and collect the ElectroTool' },
            { id: 'obj_2', label: 'Overload the energy nodes with electricity' },
            { id: 'obj_3', label: 'Find the factory core' },
            { id: 'obj_4', label: 'Retrieve the Time Crystal' },
            { id: 'obj_5', label: 'Escape through the time portal' },
            { id: 'obj_6', label: 'Defeat the Machinist' },
        ],
    },
    {
        levelId: 39,
        locationId: 'space_station',
        name: 'Space Station',
        act: '2401 · Mission 10',
        objectives: [
            { id: 'obj_0', label: 'Activate the self destruct sequence' },
            { id: 'obj_1', label: 'Shoot down the incoming TimeSplitter ships' },
            { id: 'obj_2', label: 'Escape from the spacestation' },
            { id: 'obj_3', label: 'Collect the crystals' },
        ],
    },
];

export const ARCADE_LOCATIONS: readonly ArcadeLocation[] = [
    { locationId: 'compound', name: 'Compound', act: 'Arcade & Challenge' },
    { locationId: 'streets', name: 'Streets', act: 'Arcade & Challenge' },
    { locationId: 'site', name: 'Site', act: 'Arcade & Challenge' },
    { locationId: 'chinese', name: 'Chinese Restaurant', act: 'Arcade & Challenge' },
    { locationId: 'aztec_arcade', name: 'Aztec', act: 'Arcade & Challenge' },
    { locationId: 'hangar', name: 'Hangar', act: 'Arcade & Challenge' },
    { locationId: 'ice_station', name: 'Ice Station', act: 'Arcade & Challenge' },
    { locationId: 'mexican_mission', name: 'Mexican Mission', act: 'Arcade & Challenge' },
    { locationId: 'nightclub', name: 'Nightclub', act: 'Arcade & Challenge' },
    { locationId: 'hospital', name: 'Hospital', act: 'Arcade & Challenge' },
    { locationId: 'scrapyard', name: 'Scrapyard', act: 'Arcade & Challenge' },
    { locationId: 'circus', name: 'Circus', act: 'Arcade & Challenge' },
    { locationId: 'ufopia', name: 'Ufopia', act: 'Arcade & Challenge' },
    { locationId: 'training_ground', name: 'Training Ground', act: 'Arcade & Challenge' },
    { locationId: 'chasm', name: 'Chasm', act: 'Arcade & Challenge' },
    {
        locationId: 'robot_factory_arcade',
        name: 'Robot Factory (Arcade)',
        act: 'Arcade & Challenge',
    },
    { locationId: 'scrapyard_arcade', name: 'Scrapyard (Challenge)', act: 'Arcade & Challenge' },
    { locationId: 'tileset_map', name: 'MapMaker Custom Map', act: 'MapMaker' },
    { locationId: 'main_menu', name: 'TimeSplitters 2 Main Menu', act: 'Frontend' },
    { locationId: 'mapmaker', name: 'MapMaker Editor', act: 'Frontend' },
    { locationId: 'loading_screen', name: 'Temporal Portal Transit', act: 'System' },
    { locationId: 'credits', name: 'End Credits', act: 'Frontend' },
    { locationId: 'intro_cutscene', name: 'Space Station Prologue', act: 'Cutscene' },
];
