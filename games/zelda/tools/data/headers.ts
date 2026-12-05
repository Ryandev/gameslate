/* Ported verbatim from the retired tools/build-zelda-registry.py (git history); the registry output must stay byte-identical. */
import type { ManifestHeader } from '../manifest.js';

const CAPABILITIES = ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'];

export const OOT_HEADER: ManifestHeader = {
    title: 'The Legend of Zelda: Ocarina of Time',
    capabilities: CAPABILITIES,
    difficulties: {
        normal: { label: 'Normal', rank: 0 },
        master_quest: { label: 'Master Quest', rank: 1 },
    },
    chips: [
        {
            id: 'oot-item-gate',
            label: '❖ Do I have the items needed here?',
            prompt: 'Check my current inventory, songs, and Child/Adult era against my current location and tell me if I already have what I need or what prerequisite I should grab first, without spoiling story twists.',
        },
        {
            id: 'oot-small-key',
            label: '⚷ Missing a Small Key / stuck in room',
            prompt: "Based on my current dungeon, room number, and items, what's the most commonly overlooked key or puzzle trigger near where I am?",
        },
    ],
};

export const MM_HEADER: ManifestHeader = {
    title: "The Legend of Zelda: Majora's Mask",
    capabilities: CAPABILITIES,
    difficulties: {
        day_1: { label: 'Day 1', rank: 0 },
        night_1: { label: 'Night 1', rank: 1 },
        day_2: { label: 'Day 2', rank: 2 },
        night_2: { label: 'Night 2', rank: 3 },
        day_3: { label: 'Final Day', rank: 4 },
        night_3: { label: 'Final Night', rank: 5 },
    },
    chips: [
        {
            id: 'mm-mask-check',
            label: '❖ Which mask or song helps here?',
            prompt: 'Based on my current location, transformation masks, songs, and current day/night in the 3-day cycle, what mask, song, or step should I use next without spoiling unreached areas?',
        },
        {
            id: 'mm-cycle-safety',
            label: '↺ What persists if I play Song of Time now?',
            prompt: "Based on my current inventory and progress, remind me what I'll keep vs lose if I reset the 3-day cycle with the Song of Time right now.",
        },
    ],
};
