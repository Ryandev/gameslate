import { describe, expect, it } from 'vitest';
import { splitOnNames } from './key-names.js';

describe('splitOnNames (BROWSER-10)', () => {
    it.each([
        ['no names', 'Beat your shadow', [], [['Beat your shadow', false]]],
        [
            'a name mid-line',
            'Beat your shadow, take the Longshot',
            ['Longshot'],
            [
                ['Beat your shadow, take the ', false],
                ['Longshot', true],
            ],
        ],
        [
            'the longer of two names that overlap',
            'Take the Longshot',
            ['Long', 'Longshot'],
            [
                ['Take the ', false],
                ['Longshot', true],
            ],
        ],
        ['a name only inside another word', 'Hookshots', ['Hookshot'], [['Hookshots', false]]],
        [
            'a name with a regex character in it',
            'Buy a Bomb (30) here',
            ['Bomb (30)'],
            [
                ['Buy a ', false],
                ['Bomb (30)', true],
                [' here', false],
            ],
        ],
        [
            'a name at the start and the end',
            'Bow and Bow',
            ['Bow'],
            [
                ['Bow', true],
                [' and ', false],
                ['Bow', true],
            ],
        ],
        [
            'a name inside words',
            'Crossbow, Bowser, 2Bow',
            ['Bow'],
            [['Crossbow, Bowser, 2Bow', false]],
        ],
        [
            'a name right after a failed match',
            'Bowser, the Bow',
            ['Bow'],
            [
                ['Bowser, the ', false],
                ['Bow', true],
            ],
        ],
        [
            'two names with nothing between them',
            '(A)(B) here',
            ['(A)', '(B)'],
            [
                ['(A)', true],
                ['(B)', true],
                [' here', false],
            ],
        ],
        [
            'a name after an accented letter',
            'éBow Bow',
            ['Bow'],
            [
                ['éBow ', false],
                ['Bow', true],
            ],
        ],
        ['a one-letter name, which would mark half the words', 'A key', ['A'], [['A key', false]]],
    ])('%s', (_case, text, names, want) => {
        expect(splitOnNames(text, names).map(r => [r.text, r.isName])).toEqual(want);
    });
});
