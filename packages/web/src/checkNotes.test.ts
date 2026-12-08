import { describe, expect, it } from 'vitest';
import type { CheckNotes } from './checkNotes.js';
import { checkNoteTitle, findCheckNote, formatNeeds, parseCheckNotes } from './checkNotes.js';
import { pin } from './testing/fixtures.js';

const notes: CheckNotes = {
    temple: {
        chest_4: { name: 'Map Chest', needs: [['Bow'], ['Hookshot', 'Adult']] },
        gs_0_2: { name: 'Gold Skulltula · Temple Wall', needs: [] },
    },
};

describe('check notes', () => {
    it("finds a note by the pin's id in the current location", () => {
        expect(findCheckNote(notes, 'temple', pin('chest_4'))?.name).toBe('Map Chest');
        expect(findCheckNote(notes, 'temple', pin('gs_0_2'))?.name).toBe(
            'Gold Skulltula · Temple Wall',
        );
        expect(findCheckNote(notes, 'field', pin('chest_4'))).toBeNull();
        expect(findCheckNote(notes, 'temple', pin('plain'))).toBeNull();
        expect(findCheckNote(null, 'temple', pin('chest_4'))).toBeNull();
    });

    it('reads a notes file keyed by pin id, and refuses one keyed by chest flag (contract 3)', () => {
        expect(parseCheckNotes({ locations: notes })).toEqual(notes);
        const old = { locations: { temple: { chests: { '4': { name: 'Map Chest' } }, gs: {} } } };
        expect(parseCheckNotes(old)).toBeNull();
    });

    it('describes requirements as alternatives', () => {
        expect(formatNeeds([['Bow'], ['Hookshot', 'Adult']])).toBe('Bow  — or —  Hookshot · Adult');
        expect(formatNeeds([])).toBe("nothing special once you're in this area");
        expect(formatNeeds(undefined)).toBeNull();
    });

    it("titles a pin by its note's name, else its label", () => {
        expect(checkNoteTitle(pin('gs_0_2'), { name: 'Gold Skulltula · Temple Wall' })).toBe(
            'Gold Skulltula · Temple Wall',
        );
        expect(checkNoteTitle(pin('plain_pin'), null)).toBe('plain pin');
    });
});
