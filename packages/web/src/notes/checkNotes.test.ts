import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type { CheckNotes } from './checkNotes.js';
import {
    checkNoteTitle,
    findCheckNote,
    formatNeeds,
    NOTES_OLDER,
    NOTES_UNREADABLE,
    readCheckNotes,
} from './checkNotes.js';
import { pin } from '../testing/fixtures.js';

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

    /* a location or pin id is any string: one that names an Object.prototype key isn't a note */
    it.each(['constructor', 'toString', '__proto__'])('finds no note for the id %s', id => {
        expect(findCheckNote(notes, id, pin('chest_4'))).toBeNull();
        expect(findCheckNote(notes, 'temple', pin(id))).toBeNull();
    });

    it('reads a notes file keyed by pin id', () => {
        expect(readCheckNotes({ locations: notes }, 'n.json')).toEqual({ notes, problem: null });
    });

    /* Regression: every player's file from before contract 4 only reached the console */
    it('tells the player a file keyed by chest flag (contract 3) is older, to rebuild', () => {
        const old = { locations: { temple: { chests: { '4': { name: 'Map Chest' } }, gs: {} } } };
        expect(readCheckNotes(old, 'n.json')).toEqual({ notes: null, problem: NOTES_OLDER });
    });

    it('tells the player an invalid file is unreadable, and logs why', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(readCheckNotes({ locations: { temple: 3 } }, 'n.json')).toEqual({
            notes: null,
            problem: NOTES_UNREADABLE,
        });
        expect(error).toHaveBeenCalledWith('n.json is invalid', expect.any(ZodError));
        error.mockRestore();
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
