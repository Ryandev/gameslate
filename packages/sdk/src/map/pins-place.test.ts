import { describe, expect, it } from 'vitest';
import type { PinRule } from '../catalogue/catalogue.js';
import type { GameState } from '../types.js';
import {
    findPinArea,
    findPinContextRevealWhen,
    findPinHoldsRevealWhen,
    findPinIcon,
    findPinRevealWhen,
    isPinCollected,
    isPinFindable,
    isPinHidden,
    type PinRef,
} from './pins.js';

const MET = { flag: 'yes' };
const stateIn = (locationId: string): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId,
    position: null,
    inventory: [],
    objectives: {},
    flags: { yes: true },
    flagSets: {},
});

const effects = {
    collectedBy: MET,
    hiddenWhen: MET,
    icon: 'fairy',
    revealWhen: MET,
    contextRevealWhen: MET,
    holdsRevealWhen: MET,
    area: 'cellar',
};

/* one rule of each kind: of place A, of place B, tied to no place */
const ruleOf = (at: string | undefined): PinRule[] => [
    { id: 'r', match: { labelContains: 'Fairy', ...(at ? { at } : {}) }, ...effects },
];

/* what each reader says of a pin on `place`'s map, with the player in `player` */
function readings(rules: PinRule[], place: string | undefined, player: string) {
    const pin: PinRef = { id: 'f', label: 'Stray Fairy', ...(place ? { locationId: place } : {}) };
    const state = stateIn(player);
    return {
        collected: isPinCollected(pin, rules, state),
        hidden: isPinHidden(pin, rules, state),
        icon: findPinIcon(pin, rules, state),
        reveal: findPinRevealWhen(pin, rules, state),
        context: findPinContextRevealWhen(pin, rules, state),
        holds: findPinHoldsRevealWhen(pin, rules, state),
        area: findPinArea(pin, rules, state),
        findable: isPinFindable(pin, rules, state),
    };
}
const all = (on: boolean) => ({
    collected: on,
    hidden: on,
    icon: on ? 'fairy' : undefined,
    reveal: on ? MET : undefined,
    context: on ? MET : undefined,
    holds: on ? MET : undefined,
    area: on ? 'cellar' : undefined,
    findable: on,
});

describe('a pin rule tied to a place', () => {
    it.each([
        {
            name: 'A rule, A pin, player in A',
            ruleAt: 'A',
            pinPlace: 'A',
            player: 'A',
            holds: true,
        },
        {
            name: 'A rule, A pin, player in B',
            ruleAt: 'A',
            pinPlace: 'A',
            player: 'B',
            holds: true,
        },
        {
            name: 'A rule, B pin, player in A',
            ruleAt: 'A',
            pinPlace: 'B',
            player: 'A',
            holds: false,
        },
        {
            name: 'A rule, B pin, player in B',
            ruleAt: 'A',
            pinPlace: 'B',
            player: 'B',
            holds: false,
        },
        {
            name: 'B rule, A pin, player in B',
            ruleAt: 'B',
            pinPlace: 'A',
            player: 'B',
            holds: false,
        },
        {
            name: 'B rule, B pin, player in A',
            ruleAt: 'B',
            pinPlace: 'B',
            player: 'A',
            holds: true,
        },
    ])('MAP-367: $name', ({ ruleAt, pinPlace, player, holds }) => {
        expect(readings(ruleOf(ruleAt), pinPlace, player)).toEqual(all(holds));
    });

    it.each(['A', 'B'])(
        'MAP-367: a rule with no place holds for a pin of any map (player in %s)',
        p => {
            expect(readings(ruleOf(undefined), 'A', p)).toEqual(all(true));
            expect(readings(ruleOf(undefined), 'B', p)).toEqual(all(true));
        },
    );

    it('MAP-367: a pin that does not say its place matches no rule tied to a place', () => {
        expect(readings(ruleOf('A'), undefined, 'A')).toEqual(all(false));
        expect(readings(ruleOf(undefined), undefined, 'A')).toEqual(all(true));
    });
});
