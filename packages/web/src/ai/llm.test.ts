import type { MapLandmark, PinCategory } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import {
    getLandmarkDoneState,
    isDonePlace,
    isLandmarkHidden,
    stripTrailTagForDisplay,
} from './llm.js';
import { pin, state } from '../testing/fixtures.js';

describe('getLandmarkDoneState', () => {
    const gs = (byte: number, value: number) => {
        const bytes = new Array<number>(24).fill(0);
        bytes[byte] = value;
        return state({ flagSets: { gs: bytes } });
    };
    const byte12 = gs(12, 0x02);
    const byte13 = gs(13, 0x02);

    it.each([
        ['the set bit of byte 12', byte12, { index: 12, mask: 0x02 }, true],
        ['another bit of byte 12', byte12, { index: 12, mask: 0x04 }, false],
        ['the same bit of byte 13', byte12, { index: 13, mask: 0x02 }, false],
        ['the set bit of byte 13', byte13, { index: 13, mask: 0x02 }, true],
        ['byte 12 when byte 13 is set', byte13, { index: 12, mask: 0x02 }, false],
    ])("reads a token pin's collectedBy from %s", (_name, s, bit, done) => {
        const token = pin('gs', { collectedBy: { bit: { set: 'gs', ...bit } } });
        expect(getLandmarkDoneState(token, s, new Set(), { rules: [], place: 'temple' }).done).toBe(
            done,
        );
    });

    it("doesn't decode a contract-3 pin's gsFlag (contract 4: collectedBy only)", () => {
        /* as an old registry file and wrapper held them: byte 12 of gsFlags is the low byte of
         * stats.gsFlags3, which the old code read; such a pin no longer parses (LandmarkSchema) */
        const old = { ...pin('gs'), gsFlag: { index: 12, mask: 0x02 } } as unknown as MapLandmark;
        const contract3 = { ...byte12, stats: { gsFlags3: 0x02 } };
        expect(
            getLandmarkDoneState(old, contract3, new Set(), { rules: [], place: 'temple' }).done,
        ).toBe(false);
    });

    it("marks a pin done automatically when a pack rule's condition is met", () => {
        const rules = [
            { id: 'statues', match: { label: 'Statue' }, collectedBy: { flag: 'statue_on' } },
        ];
        const statue = pin('st', { label: 'Statue' });
        expect(
            getLandmarkDoneState(statue, state({ flags: { statue_on: true } }), new Set(), {
                rules: rules,
                place: 'temple',
            }),
        ).toEqual({ done: true, auto: true, manual: false });
        expect(
            getLandmarkDoneState(statue, state({ flags: { statue_on: false } }), new Set(), {
                rules: rules,
                place: 'temple',
            }),
        ).toEqual({ done: false, auto: false, manual: false });
        expect(
            getLandmarkDoneState(statue, state(), new Set(['temple:st']), {
                rules: rules,
                place: 'temple',
            }),
        ).toEqual({
            done: true,
            auto: false,
            manual: true,
        });
    });

    /* Regression: rules got the raw pin, so a kind rule missed a pin the map draws as that kind */
    it('matches a kind rule against the kind the map draws a kind-less pin as', () => {
        const rules = [{ id: 'pois', match: { kind: 'poi' }, collectedBy: { flag: 'seen' } }];
        const seen = state({ flags: { seen: true } });
        expect(
            getLandmarkDoneState(pin('sign'), seen, new Set(), { rules: rules, place: 'temple' })
                .done,
        ).toBe(true);
        const gate = pin('gate', { requiresObjective: 'open_gate' });
        expect(
            getLandmarkDoneState(gate, seen, new Set(), { rules: rules, place: 'temple' }).done,
        ).toBe(false);
    });
});

describe('isLandmarkHidden', () => {
    it('matches a kind rule against the kind the map draws a kind-less pin as', () => {
        const rules = [{ id: 'entries', match: { kind: 'entry' }, hiddenWhen: { flag: 'night' } }];
        const night = state({ flags: { night: true } });
        expect(isLandmarkHidden(pin('door', { spoilerFree: true }), night, rules, 'temple')).toBe(
            true,
        );
        expect(isLandmarkHidden(pin('sign'), night, rules, 'temple')).toBe(false);
    });
});

describe('stripTrailTagForDisplay', () => {
    it('drops the meta tags the model ends a reply with, and a half-streamed one', () => {
        const reply = [
            'The witch in this clearing needs medicine from the potion shop.',
            '[[WAYPOINT:act_witch|Set waypoint to Witch]]',
            '[[ASK:More info on Red Potion|Where is the potion shop?]]',
        ].join('\n');
        expect(stripTrailTagForDisplay(reply)).toBe(
            'The witch in this clearing needs medicine from the potion shop.',
        );
        expect(stripTrailTagForDisplay('Go north. [[TRAIL:a,b')).toBe('Go north.');
    });
});

describe('getLandmarkDoneState: a category that is still a place (MAP-62)', () => {
    const categories: PinCategory[] = [
        { id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true },
        { id: 'chests', label: 'Chests', shownByDefault: true },
    ];
    const opened = state({ flags: { opened: true } });
    const tracked = (category: string) => pin('p', { category, collectedBy: { flag: 'opened' } });

    it.each([
        { name: 'a flagged category the game ticked', category: 'doors', s: opened, place: true },
        { name: 'a category without the flag', category: 'chests', s: opened, place: false },
        { name: 'a flagged category not yet ticked', category: 'doors', s: state(), place: false },
        {
            name: 'a flagged category the player ticked by hand',
            category: 'doors',
            s: state(),
            manual: ['temple:p'],
            place: false,
        },
        {
            name: 'a flagged category ticked by both',
            category: 'doors',
            s: opened,
            manual: ['temple:p'],
            place: false,
        },
    ])('$name: is a done place: $place', ({ category, s, manual = [], place }) => {
        const done = getLandmarkDoneState(tracked(category), s, new Set(manual), {
            rules: [],
            place: 'temple',
        });
        expect(isDonePlace(tracked(category), done, categories)).toBe(place);
    });

    it('is no place when the caller has no categories', () => {
        const done = getLandmarkDoneState(tracked('doors'), opened, new Set(), {
            rules: [],
            place: 'temple',
        });
        expect(done.done).toBe(true);
        expect(isDonePlace(tracked('doors'), done, undefined)).toBe(false);
    });
});
