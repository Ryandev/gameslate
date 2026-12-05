import { describe, expect, it } from 'vitest';
import type { CheckNotes } from './checkNotes.js';
import { checkNoteTitle, findCheckNote, formatNeeds } from './checkNotes.js';
import { pin } from './testing/fixtures.js';

const notes: CheckNotes = {
    temple: {
        chests: { '4': { name: 'Map Chest', needs: [['Bow'], ['Hookshot', 'Adult']] } },
        gs: { '2': { name: 'GS Temple Wall', needs: [] } },
    },
};

describe('check notes', () => {
    it('finds a note by chest flag or Gold Skulltula mask in the current location', () => {
        expect(findCheckNote(notes, 'temple', pin('chest', { chestFlag: 4 }))?.name).toBe(
            'Map Chest',
        );
        expect(
            findCheckNote(notes, 'temple', pin('gs', { gsFlag: { index: 0, mask: 2 } }))?.name,
        ).toBe('GS Temple Wall');
        expect(findCheckNote(notes, 'field', pin('chest', { chestFlag: 4 }))).toBeNull();
        expect(findCheckNote(notes, 'temple', pin('plain'))).toBeNull();
        expect(findCheckNote(null, 'temple', pin('chest', { chestFlag: 4 }))).toBeNull();
    });

    it('describes requirements as alternatives', () => {
        expect(formatNeeds([['Bow'], ['Hookshot', 'Adult']])).toBe('Bow  — or —  Hookshot · Adult');
        expect(formatNeeds([])).toBe("nothing special once you're in this area");
        expect(formatNeeds(undefined)).toBeNull();
    });

    it('titles Gold Skulltulas without the GS prefix', () => {
        const gs = pin('gs', { gsFlag: { index: 0, mask: 2 } });
        expect(checkNoteTitle(gs, { name: 'GS Temple Wall' })).toBe('Gold Skulltula · Temple Wall');
        expect(checkNoteTitle(pin('chest'), { name: 'Map Chest' })).toBe('Map Chest');
        expect(checkNoteTitle(pin('plain_pin'), null)).toBe('plain pin');
    });
});
