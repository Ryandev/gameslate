import type { ReferenceEntry, ReferenceSection } from '@gameslate/sdk';

/* Ocarina buttons as glyph names the generic sequence renderer understands. */
const SONGS: Array<{ id: string; title: string; notes: string[]; effect: string; warp?: boolean }> =
    [
        {
            id: 'song_lullaby',
            title: "Zelda's Lullaby",
            notes: ['left', 'up', 'right', 'left', 'up', 'right'],
            effect: "Activates Triforce floor crests, opens Zora's Waterfall, and summons Great Fairies.",
        },
        {
            id: 'song_epona',
            title: "Epona's Song",
            notes: ['up', 'left', 'right', 'up', 'left', 'right'],
            effect: 'Calls Epona across Hyrule Field and yields fresh milk from cows.',
        },
        {
            id: 'song_saria',
            title: "Saria's Song",
            notes: ['down', 'right', 'left', 'down', 'right', 'left'],
            effect: 'Speaks with Saria telepathically and cheers up Darunia in Goron City.',
        },
        {
            id: 'song_sun',
            title: "Sun's Song",
            notes: ['right', 'down', 'up', 'right', 'down', 'up'],
            effect: 'Toggles Hyrule between Day and Night and freezes nearby ReDeads/Gibdos.',
        },
        {
            id: 'song_time',
            title: 'Song of Time',
            notes: ['right', 'a', 'down', 'right', 'a', 'down'],
            effect: 'Opens the Door of Time and shifts blue Time Blocks.',
        },
        {
            id: 'song_storms',
            title: 'Song of Storms',
            notes: ['a', 'down', 'up', 'a', 'down', 'up'],
            effect: 'Summons rain, drains the Kakariko Windmill well, and reveals grotto holes.',
        },
        {
            id: 'song_minuet',
            title: 'Minuet of Forest',
            notes: ['a', 'up', 'left', 'right', 'left', 'right'],
            effect: 'Warps to the Sacred Forest Meadow outside the Forest Temple.',
            warp: true,
        },
        {
            id: 'song_bolero',
            title: 'Bolero of Fire',
            notes: ['down', 'a', 'down', 'a', 'right', 'down', 'right', 'down'],
            effect: 'Warps to the Death Mountain Crater pedestal outside the Fire Temple.',
            warp: true,
        },
        {
            id: 'song_serenade',
            title: 'Serenade of Water',
            notes: ['a', 'down', 'right', 'right', 'left'],
            effect: 'Warps to Lake Hylia above the Water Temple.',
            warp: true,
        },
        {
            id: 'song_requiem',
            title: 'Requiem of Spirit',
            notes: ['a', 'down', 'a', 'right', 'down', 'a'],
            effect: 'Warps to the Desert Colossus outside the Spirit Temple.',
            warp: true,
        },
        {
            id: 'song_nocturne',
            title: 'Nocturne of Shadow',
            notes: ['left', 'right', 'right', 'a', 'left', 'right', 'down'],
            effect: 'Warps to the Kakariko Graveyard ledge outside the Shadow Temple.',
            warp: true,
        },
        {
            id: 'song_prelude',
            title: 'Prelude of Light',
            notes: ['up', 'right', 'up', 'right', 'left', 'up'],
            effect: 'Warps directly to the Temple of Time.',
            warp: true,
        },
    ];

const songEntry = (s: (typeof SONGS)[number]): ReferenceEntry => ({
    id: s.id,
    title: s.title,
    sequence: s.notes,
    notes: [s.effect],
    revealWhen: { has: s.id },
});

export const reference: ReferenceSection[] = [
    {
        id: 'songs',
        title: 'Ocarina Songs',
        defaultOpen: true,
        entries: SONGS.filter(s => !s.warp).map(songEntry),
    },
    {
        id: 'warp_songs',
        title: 'Warp Songs',
        entries: SONGS.filter(s => s.warp).map(songEntry),
    },
    {
        id: 'age_items',
        title: 'Child vs Adult Gear',
        badge: 'Age Rules',
        entries: [
            {
                id: 'age_rules',
                title: 'What each age can use',
                rows: [
                    {
                        label: 'Child Only',
                        detail: 'Kokiri Sword, Deku Shield, Fairy Slingshot, Boomerang, Deku Sticks and the Happy Mask Shop masks.',
                    },
                    {
                        label: 'Adult Only',
                        detail: "Master Sword & Biggoron's Sword, Fairy Bow, Hookshot/Longshot, Megaton Hammer, Iron & Hover Boots, Goron & Zora Tunics, Mirror Shield, Silver & Golden Gauntlets.",
                    },
                    {
                        label: 'Both Ages',
                        detail: "Hylian Shield, Bombs & Bombchus, Deku Nuts, Lens of Truth, Din's Fire / Farore's Wind / Nayru's Love, Bottles, scales and the Ocarina.",
                    },
                ],
            },
        ],
    },
    {
        id: 'time_travel',
        title: 'Switching Ages',
        badge: 'Temple of Time',
        entries: [
            {
                id: 'switching',
                title: 'Travelling through time',
                rows: [
                    {
                        label: 'Child → Adult',
                        detail: 'Draw the Master Sword from its pedestal behind the Door of Time.',
                    },
                    {
                        label: 'Adult → Child',
                        detail: 'Return the Master Sword to the pedestal. Kept items carry over; age-locked ones just grey out.',
                    },
                    {
                        label: 'Quick Return',
                        detail: 'Prelude of Light warps you straight to the Temple of Time.',
                    },
                ],
            },
        ],
    },
];
