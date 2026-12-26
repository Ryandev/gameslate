import { describe, expect, it } from 'vitest';
import { untestedToSay } from './tested-with.js';

describe('untestedToSay', () => {
    it.each([
        /* a newer core it was tested with, and not this one: update GameSlate (SETTINGS-150) */
        [['2.5.0'], '2.4.2', true],
        [['2.3.0', '2.5.0'], '2.4.2', true],
        [['3.0.0'], '2.4.2', true],
    ])(
        'SETTINGS-150: says "not tested" for %j on core %s, where updating GameSlate helps',
        (tested, core, said) => {
            expect(untestedToSay(tested, core)).toBe(said);
        },
    );

    it.each([
        /* only older cores listed: nothing the player can do (the 2.4.2 tester build, Doom) */
        [['2.3.0'], '2.4.2'],
        /* none listed */
        [[], '2.4.2'],
        /* this core is listed, even with a newer one beside it */
        [['2.4.2'], '2.4.2'],
        [['2.4.2', '2.5.0'], '2.4.2'],
        /* a label that is no version can't be compared: never a reason to say it */
        [['test'], '2.4.2'],
        [['test', '2.3.0'], '2.4.2'],
        /* a core with no plain version (a development build) can't be compared either */
        [['2.5.0'], 'dev'],
    ])('SETTINGS-150: says nothing for %j on core %s', (tested, core) => {
        expect(untestedToSay(tested, core)).toBe(false);
    });
});
