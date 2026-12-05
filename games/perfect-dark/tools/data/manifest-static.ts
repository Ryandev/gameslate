/* Hand-written parts of the Perfect Dark manifest that don't come from the decomp. */

export const MENU_LOCATIONS = {
    title_menu: { name: 'Agent File Select', act: 'Main Menu' },
    bootpak_menu: { name: 'Controller Pak Menu', act: 'System Menu' },
    credits: { name: 'End Credits', act: 'Finale' },
    menu_4mb: { name: 'Solo Menu', act: 'Main Menu' },
} as const;

export const DIFFICULTIES = {
    agent: { label: 'Agent', rank: 0 },
    special_agent: { label: 'Special Agent', rank: 1 },
    perfect_agent: { label: 'Perfect Agent', rank: 2 },
    perfect_dark: { label: 'Perfect Dark', rank: 3 },
} as const;

export const CAPABILITIES = [
    'location',
    'map_2d',
    'objectives',
    'inventory',
    'stats',
    'chat_chips',
] as const;

export const CHIPS = [
    {
        id: 'pd-gadget-check',
        label: '❖ Which gadget do I use here?',
        prompt: 'Based on my current incomplete objectives and inventory, which gadget or item is meant for my next objective, without spoiling later stages?',
    },
    {
        id: 'pd-difficulty-diff',
        label: '◈ Explain my difficulty objectives',
        prompt: "Briefly summarize what my current difficulty setting requires in this mission that's still incomplete.",
    },
] as const;

/* Chicago's street layer keeps hand-placed landmarks instead of generated ones. */
export const CHICAGO_STREET_LANDMARKS = [
    {
        id: 'spawn_alley',
        label: 'Alley Start',
        world: [528, 77, 3494],
        kind: 'entry',
        spoilerFree: true,
    },
    {
        id: 'drop_point',
        label: 'Drop Point',
        world: [1578, -87, -605],
        kind: 'objective',
        requiresObjective: 'obj_0',
    },
    {
        id: 'vcab_taxi',
        label: 'Parked V-Cab',
        world: [-1412, -75, 1930],
        kind: 'objective',
        requiresObjective: 'obj_3',
    },
    {
        id: 'fbi_limo',
        label: 'Parked Limousine',
        world: [51, 15, 190],
        kind: 'objective',
        requiresObjective: 'obj_1',
    },
    {
        id: 'g5_switch',
        label: 'G5 Garage Exit',
        world: [2151, 115, -1578],
        kind: 'exit',
        requiresObjective: 'obj_4',
    },
] as const;
