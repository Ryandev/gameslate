import type { PinRule } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { getLandmarkDoneState, isLandmarkHidden } from './llm.js';
import { isPinVisible, type PinVisibilityContext } from '../map/pinVisibility.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import { pin, state } from '../testing/fixtures.js';
import { pinSpoilerView } from '../spoilers/pinSpoilers.js';
import { scopeAt } from '../testing/spoilers.js';

/* MAP-367, MAP-368: a rule tied to a place holds for the pins of that place's map only: the map
 * the caller says the pin is on, not where the player stands. */

const fairy = pin('fairy', { label: 'Stray Fairy' });
const rulesAt = (at: string | undefined): PinRule[] => [
    {
        id: 'r',
        match: { labelContains: 'Fairy', ...(at ? { at } : {}) },
        collectedBy: { flag: 'yes' },
        hiddenWhen: { flag: 'yes' },
    },
];
/* the player in `player`, looking at the map of `viewed` */
const CASES = [
    { name: 'A rule, A map, player in A', at: 'A', viewed: 'A', player: 'A', holds: true },
    { name: 'A rule, A map, player in B', at: 'A', viewed: 'A', player: 'B', holds: true },
    { name: 'A rule, B map, player in A', at: 'A', viewed: 'B', player: 'A', holds: false },
    { name: 'A rule, B map, player in B', at: 'A', viewed: 'B', player: 'B', holds: false },
    { name: 'B rule, A map, player in B', at: 'B', viewed: 'A', player: 'B', holds: false },
    { name: 'B rule, B map, player in A', at: 'B', viewed: 'B', player: 'A', holds: true },
    { name: 'no place, B map, player in A', at: undefined, viewed: 'B', player: 'A', holds: true },
    { name: 'no place, A map, player in B', at: undefined, viewed: 'A', player: 'B', holds: true },
] as const;

describe('pin rules tied to a place, by the map the pin is on', () => {
    it.each(CASES)('MAP-368: $name', ({ at, viewed, player, holds }) => {
        const s = state({ locationId: player, flags: { yes: true } });
        const rules = rulesAt(at);
        expect(getLandmarkDoneState(fairy, s, new Set(), { rules, place: viewed }).auto).toBe(
            holds,
        );
        expect(isLandmarkHidden(fairy, s, rules, viewed)).toBe(holds);
        const ctx: PinVisibilityContext = {
            gameState: s,
            locationId: viewed,
            manualDoneForGame: undefined,
            pinRules: rules,
            mapOptions: mapOptionsFromSaved({}),
            liveNpcCoveredRooms: new Set(),
            liveCoveredRooms: new Set(),
            activeObjectiveIds: new Set(),
            difficultyUnknown: false,
            isSpotlighted: () => false,
            categoryShown: () => true,
            pinCategories: [],
        };
        expect(isPinVisible(fairy, ctx)).toBe(!holds);
    });

    it('MAP-368: the spoiler level takes a pin as to find by the rule of the map it is on', () => {
        /* A's rule gives its fairies a state not yet met: to find, so held back at "found" */
        const rules: PinRule[] = [
            { id: 'r', match: { labelContains: 'Fairy', at: 'A' }, collectedBy: { flag: 'no' } },
        ];
        const view = (viewed: string, player: string) => {
            const s = state({ locationId: player, flags: { no: false } });
            const sc = {
                scope: scopeAt('found', { state: s }),
                state: s,
                pinRules: rules,
                manualDoneForGame: undefined,
                pinCategories: [],
            };
            return pinSpoilerView(fairy, viewed, sc);
        };
        expect(view('A', 'B')).not.toBe('shown');
        expect(view('A', 'A')).not.toBe('shown');
        expect(view('B', 'A')).toBe('shown');
        expect(view('B', 'B')).toBe('shown');
    });
});
