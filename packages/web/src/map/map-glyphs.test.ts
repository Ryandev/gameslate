import { describe, expect, it } from 'vitest';
import { PIN_GLYPHS, type PinCategory } from '@mabelguide/sdk';
import { GLYPH_SHAPES, glyphFor } from './map-glyphs.js';

const pin = (category?: string) => ({
    id: 'p',
    label: 'P',
    world: [0, 0, 0] as [number, number, number],
    ...(category ? { category } : {}),
});
const categories: PinCategory[] = [
    { id: 'keys', label: 'Keys', shownByDefault: true, icon: 'key' },
    { id: 'secrets', label: 'Secrets', shownByDefault: true, icon: 'secret' },
    { id: 'plain', label: 'Plain', shownByDefault: true },
];

describe('glyphFor', () => {
    it('rings enemies red, NPCs green, inventory blue, places neutral and secrets gold', () => {
        expect(glyphFor(pin(), 'enemy', categories)).toEqual({ glyph: 'enemy', role: 'enemy' });
        expect(glyphFor(pin(), 'npc', categories)).toEqual({ glyph: 'npc', role: 'npc' });
        expect(glyphFor(pin(), 'exit', categories)).toEqual({ glyph: 'exit', role: 'place' });
        expect(glyphFor(pin('keys'), 'objective', categories)).toEqual({
            glyph: 'key',
            role: 'item',
        });
        expect(glyphFor(pin('secrets'), 'poi', categories)).toEqual({
            glyph: 'secret',
            role: 'secret',
        });
    });

    it('draws a generic item glyph for a category without an icon, and nothing for an uncategorised pin', () => {
        expect(glyphFor(pin('plain'), 'poi', categories)).toEqual({ glyph: 'item', role: 'item' });
        expect(glyphFor(pin(), 'poi', categories)).toBeNull();
    });
});

describe('glyphFor doors and switches', () => {
    it('gives doors and switches the mechanism ring', () => {
        const cats: PinCategory[] = [
            { id: 'doors', label: 'Doors', shownByDefault: true, icon: 'door' },
            { id: 'switches', label: 'Switches', shownByDefault: true, icon: 'switch' },
        ];
        expect(glyphFor(pin('doors'), 'poi', cats)).toEqual({ glyph: 'door', role: 'mechanism' });
        expect(glyphFor(pin('switches'), 'poi', cats)).toEqual({
            glyph: 'switch',
            role: 'mechanism',
        });
    });
});

describe('GLYPH_SHAPES', () => {
    it('draws exactly the glyphs the sdk lets a pack name', () => {
        expect(Object.keys(GLYPH_SHAPES).sort()).toEqual([...PIN_GLYPHS].sort());
    });
});
