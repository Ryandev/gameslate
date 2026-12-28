import { describe, expect, it } from 'vitest';
import { levelDrawnInTime } from '../tools/ui-check-demo-islands.mjs';

/* what the Demo page's check reads of a load, sample by sample */
const at = (built: number | null, builtOf: number | null, drawn: boolean) => ({
    built,
    builtOf,
    drawn,
});

describe("MAP-52, DEMO-51: the Demo page draws the player's level as soon as it can", () => {
    it.each([
        ['every level built, drawn on the way', [at(8, 39, true), at(39, 39, true)], true],
        ['every level built, drawn only at the end', [at(8, 39, false), at(39, 39, true)], false],
        ['one place built, drawn with its last part', [at(3, 4, false), at(4, 4, true)], true],
        [
            'one place built, drawn once the count is gone',
            [at(4, 4, false), at(null, null, true)],
            true,
        ],
        ['one place built, never drawn', [at(3, 4, false), at(4, 4, false)], false],
        ['drawn with no build seen', [at(null, null, true)], false],
    ])('%s', (_name, seen, ok) => {
        expect(levelDrawnInTime(seen)).toBe(ok);
    });
});
