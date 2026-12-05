import { describe, expect, it } from 'vitest';
import { AssetOutputSchema, NOTES_MAX_CHARS } from './assets.js';

const notes = (json: string) => AssetOutputSchema.safeParse({ kind: 'notes', id: 'n', json });

describe('notes outputs', () => {
    it('take the text of one JSON object', () => {
        expect(notes('{"b": {"2": 1, "1": 2}}').success).toBe(true);
    });

    it.each([
        ['not JSON', '{"a": '],
        ['an array', '[1]'],
        ['a string', '"x"'],
        ['null', 'null'],
        ['too long', `{"a": "${'x'.repeat(NOTES_MAX_CHARS)}"}`],
    ])('refuse %s', (_what, json) => {
        expect(notes(json).success).toBe(false);
    });
});
