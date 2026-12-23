import { describe, expect, it } from 'vitest';
import { actorLabelToSlug } from './actor-slug.js';

/** Every chest label the packs use (surveyed 2026-12-23, #279): each keeps the key `chest`. */
const CHEST_LABELS = [
    'Chest',
    'chest',
    'Treasure Chest',
    'Empty Chest',
    'Small Key Chest',
    'Hookshot Chest',
    'Lens of Truth Chest',
    'Purple Rupee Chest (50)',
    'Small Chest (Spirit Temple)',
    'Plunder Chest',
    'Sunken chest (Chart 5)',
    'Submarine’s chest',
    'Lookout platform chest',
    'Chest: Tonic',
    'Chest: Potion x2',
    'Chest: 100 G',
];

describe('MAP-55: actorLabelToSlug', () => {
    it.each(CHEST_LABELS)('the chest label "%s" is filed as chest', label => {
        expect(actorLabelToSlug(label)).toBe('chest');
    });

    it.each([
        ['Treasure Chest Man', 'treasure_chest_man'],
        ['Chest Shop Girl', 'chest_shop_girl'],
        ['Treasure Chest Shop', 'treasure_chest_shop'],
        ['Chest Mimic (night)', 'chest_mimic'],
        ['Boss Key Chest Guard', 'boss_key_chest_guard'],
    ])('a name holding "chest" that is not a chest keeps its own key: %s → %s', (label, slug) => {
        expect(actorLabelToSlug(label)).toBe(slug);
    });

    it('files a boss key chest, bracketed or not, as boss_chest', () => {
        expect(actorLabelToSlug('Boss Key Chest (Fire Temple)')).toBe('boss_chest');
    });

    it.each([
        ['Deku Guard', 'deku_guard'],
        ['Small Key Chest', 'chest'],
        ['Boss Key Chest', 'boss_chest'],
        ['Anju', 'anju'],
        ["Smith's Helper (night)", 'smiths_helper'],
    ])('%s → %s', (label, slug) => {
        expect(actorLabelToSlug(label)).toBe(slug);
    });
});
