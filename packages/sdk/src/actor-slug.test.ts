import { describe, expect, it } from 'vitest';
import { actorLabelToSlug } from './actor-slug.js';

describe('actorLabelToSlug', () => {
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
