import type { CatalogueMission, Condition } from '@gameslate/sdk';
import { BONUS_MASKS, MASK_SHOP, SPELLS, TRADE_SEQUENCE } from './items.js';

const stone = (id: string, title: string, dungeon: string): CatalogueMission => ({
    id: `stone_${id}`,
    title,
    group: 'main',
    section: 'Spiritual Stones',
    detail: dungeon,
    done: { has: id },
    ask: `How do I reach ${dungeon} and obtain ${title} from my current progress?`,
});

const medallion = (id: string, title: string, dungeon: string): CatalogueMission => ({
    id: `medallion_${id}`,
    title,
    group: 'main',
    section: 'Sage Medallions',
    detail: dungeon,
    done: { has: `medallion_${id}` },
    ask: `How do I reach ${dungeon} and obtain the ${title} from my current progress?`,
});

/** House of Skulltula (Kakariko) token rewards. */
const SKULLTULA_REWARDS = [
    { tokens: 10, reward: "Adult's Wallet" },
    { tokens: 20, reward: 'Stone of Agony' },
    { tokens: 30, reward: "Giant's Wallet" },
    { tokens: 40, reward: 'Bombchus (10)' },
    { tokens: 50, reward: 'Piece of Heart' },
    { tokens: 100, reward: 'Huge Rupee (repeatable)' },
] as const;

/** Trade step i is behind you once you hold any later item (or the finished sword). */
function heldAfter(index: number): Condition {
    const later = TRADE_SEQUENCE.slice(index + 1).map(t => ({ has: t.id }));
    return { any: [...later, { has: 'biggoron_sword' }] };
}

/** Mask step i is behind you once paid back (`eventChkInf` `0x8c..0x8f`) or holding a later/bonus mask. */
function maskHeldAfter(index: number): Condition {
    const step = MASK_SHOP[index];
    return {
        any: [
            ...(step ? [{ flag: step.paidFlag }] : []),
            ...MASK_SHOP.slice(index + 1).map(m => ({ has: m.id })),
            ...BONUS_MASKS.map(m => ({ has: m.id })),
        ],
    };
}

export const missions: CatalogueMission[] = [
    stone('kokiri_emerald', "Kokiri's Emerald", 'Inside the Deku Tree'),
    stone('goron_ruby', "Goron's Ruby", "Dodongo's Cavern"),
    stone('zora_sapphire', "Zora's Sapphire", "Inside Jabu-Jabu's Belly"),
    medallion('light', 'Light Medallion', 'Temple of Time'),
    medallion('forest', 'Forest Medallion', 'Forest Temple'),
    medallion('fire', 'Fire Medallion', 'Fire Temple'),
    medallion('water', 'Water Medallion', 'Water Temple'),
    medallion('shadow', 'Shadow Medallion', 'Shadow Temple'),
    medallion('spirit', 'Spirit Medallion', 'Spirit Temple'),
    {
        id: 'ganons_castle',
        title: "Light Arrows & Ganon's Castle",
        group: 'main',
        section: "Ganon's Castle",
        detail: "Temple of Time → Inside Ganon's Castle",
        done: { has: 'light_arrows' },
        steps: [
            {
                id: 'all_medallions',
                label: 'Awaken all six Sages',
                done: {
                    all: [
                        { has: 'medallion_light' },
                        { has: 'medallion_forest' },
                        { has: 'medallion_fire' },
                        { has: 'medallion_water' },
                        { has: 'medallion_shadow' },
                        { has: 'medallion_spirit' },
                    ],
                },
            },
            {
                id: 'receive_light_arrows',
                label: 'Meet Zelda in the Temple of Time for the Light Arrows',
                done: { has: 'light_arrows' },
            },
        ],
        ask: "What do I still need before entering Ganon's Castle?",
    },

    ...SKULLTULA_REWARDS.map((r): CatalogueMission => ({
        id: `skulltula_house_${r.tokens}`,
        title: r.reward,
        group: 'side',
        section: 'House of Skulltula',
        detail: `${r.tokens} Gold Skulltula tokens`,
        done: { counter: 'skulltulas', gte: r.tokens },
        progress: { counter: 'skulltulas', target: r.tokens },
    })),

    {
        id: 'biggoron_trade',
        title: "Biggoron's Sword",
        group: 'side',
        section: 'Biggoron Trade Sequence',
        detail: 'Adult trade sequence, starting with the Pocket Egg from the Kakariko cucco lady',
        done: { has: 'biggoron_sword' },
        steps: TRADE_SEQUENCE.map((t, i) => ({
            id: t.id,
            label: `${t.label}: ${t.next}`,
            done: heldAfter(i),
        })),
        ask: 'Where am I in the Biggoron trade sequence and where do I take my current trade item next?',
    },

    {
        id: 'mask_shop',
        title: 'Happy Mask Shop',
        group: 'side',
        section: 'Happy Mask Shop',
        detail: "Child trade sequence in Hyrule Market after showing Zelda's Letter to the Kakariko guard",
        done: {
            any: [
                { flag: 'paid_bunny_hood' },
                { has: 'mask_of_truth' },
                ...BONUS_MASKS.map(m => ({ has: m.id })),
            ],
        },
        steps: MASK_SHOP.slice(0, -1).map((m, i) => ({
            id: m.id,
            label: `${m.label} → ${m.buyer}`,
            done: maskHeldAfter(i),
        })),
        availableWhen: { not: { counter: 'isAdult', gte: 1 } },
        ask: 'Which Happy Mask Shop mask am I on, and who buys it?',
    },

    {
        id: 'epona',
        title: 'Epona',
        group: 'side',
        section: 'Side Quests',
        detail: 'Lon Lon Ranch (Child & Adult)',
        done: { flag: 'epona_obtained' },
        steps: [
            {
                id: 'learn_eponas_song',
                label: "Learn Epona's Song from Malon at Lon Lon Ranch",
                done: { has: 'song_epona' },
            },
            {
                id: 'win_ingo_race',
                label: 'Beat Ingo twice at Lon Lon Ranch as Adult Link (50 rupees)',
                done: { flag: 'epona_obtained' },
            },
        ],
        ask: 'How do I unlock Epona at Lon Lon Ranch from my current state?',
    },

    {
        id: 'gerudo_training',
        title: "Gerudo's Fortress & Ice Arrows",
        group: 'side',
        section: 'Side Quests',
        detail: "Thieves' Hideout → Gerudo Training Ground",
        done: { has: 'ice_arrows' },
        steps: [
            {
                id: 'rescue_carpenters',
                label: "Rescue the four carpenters in Thieves' Hideout for Gerudo's Card",
                done: { has: 'gerudo_card' },
            },
            {
                id: 'clear_gtg',
                label: 'Collect the keys inside Gerudo Training Ground to reach the Ice Arrows',
                done: { has: 'ice_arrows' },
            },
        ],
        ask: "How do I earn Gerudo's Card and get through Gerudo Training Ground for the Ice Arrows?",
    },

    {
        id: 'fire_arrows_quest',
        title: 'Fire Arrows',
        group: 'side',
        section: 'Side Quests',
        detail: 'Shoot the rising sun from the Lake Hylia warp island after clearing the Water Temple',
        done: { has: 'fire_arrows' },
        ask: 'How do I obtain the Fire Arrows at Lake Hylia?',
    },

    {
        id: 'diving_scale',
        title: 'Silver & Golden Scale',
        group: 'side',
        section: 'Side Quests',
        detail: "Zora's Domain diving game → Lake Hylia Fishing Pond",
        done: { has: 'golden_scale' },
        steps: [
            {
                id: 'silver_scale_step',
                label: "Win Zora's Domain diving game as Child Link for the Silver Scale",
                done: { any: [{ has: 'silver_scale' }, { has: 'golden_scale' }] },
            },
            {
                id: 'golden_scale_step',
                label: 'Catch a 10+ pound fish at Lake Hylia as Adult Link for the Golden Scale',
                done: { has: 'golden_scale' },
            },
        ],
        ask: 'How do I get the Silver Scale and Golden Scale?',
    },

    {
        id: 'song_sun_quest',
        title: "Sun's Song",
        group: 'side',
        section: 'Optional Melodies',
        detail: "Royal Family's Tomb in Kakariko Graveyard (play Zelda's Lullaby at the royal crest)",
        done: { has: 'song_sun' },
        ask: "How do I reach the Royal Family's Tomb and learn the Sun's Song?",
    },

    {
        id: 'song_storms_quest',
        title: 'Song of Storms',
        group: 'side',
        section: 'Optional Melodies',
        detail: 'Talk to Guru-Guru inside the Kakariko Windmill as Adult Link with the Ocarina',
        done: { has: 'song_storms' },
        ask: 'How do I learn the Song of Storms in Kakariko Village?',
    },

    ...SPELLS.map((s): CatalogueMission => ({
        id: `spell_${s.id}`,
        title: s.label,
        group: 'side',
        section: 'Great Fairy Spells',
        detail: s.where,
        done: { has: s.id },
        ask: `How do I reach the ${s.where} to learn ${s.label}?`,
    })),
];
