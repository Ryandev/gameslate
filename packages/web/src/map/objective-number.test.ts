import { describe, expect, it } from 'vitest';
import { findObjectiveNumber } from './objective-number.js';

describe('findObjectiveNumber', () => {
    it.each([
        [
            '2. Locate the hangar',
            { number: '2', tag: 'Locate the hangar', row: 'Locate the hangar' },
        ],
        ['12. 3 guards', { number: '12', tag: '3 guards', row: '3 guards' }],
        ['Secret 3 of 4', { number: '3', tag: 'Secret 3', row: 'Secret 3 of 4' }],
        ['Secret 10 of 12', { number: '10', tag: 'Secret 10', row: 'Secret 10 of 12' }],
    ])('MAP-512, MAP-515: reads the number of "%s"', (label, expected) => {
        expect(findObjectiveNumber(label)).toEqual(expected);
    });

    it.each([
        'Collect 2 of 5 hearts',
        'Find secret 1 of 4',
        'Find secret 1 of 4, about 8 m north',
        '1.5 km',
        '1.5 km to the gate',
        '2.Locate the hangar',
        '123. Locate the hangar',
        '0. Locate the hangar',
        'Secret 5 of 4',
        'Secret 0 of 4',
        'Secret 3',
        '3 of 4',
        'Objective 1',
        'Get the Blue Passcard (opens 2 doors)',
        '',
    ])('MAP-512: "%s" has no number of its own', label => {
        expect(findObjectiveNumber(label)).toBeUndefined();
    });
});
