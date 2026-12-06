import { describe, expect, it } from 'vitest';
import { getLandmarkDoneState, isLandmarkHidden, stripTrailTagForDisplay } from './llm.js';
import { pin, state } from './testing/fixtures.js';

describe('getLandmarkDoneState', () => {
    /* gsFlags byte 12 is the low byte of the stats word gsFlags3 (little-endian, 4 bytes a word). */
    const byte12 = state({ stats: { gsFlags3: 0x02 } });
    const byte13 = state({ stats: { gsFlags3: 0x0200 } });

    it.each([
        ['the set bit of byte 12', byte12, { index: 12, mask: 0x02 }, true],
        ['another bit of byte 12', byte12, { index: 12, mask: 0x04 }, false],
        ['the same bit of byte 13', byte12, { index: 13, mask: 0x02 }, false],
        ['the set bit of byte 13', byte13, { index: 13, mask: 0x02 }, true],
        ['byte 12 when byte 13 is set', byte13, { index: 12, mask: 0x02 }, false],
    ])('reads a token pin from %s', (_name, s, gsFlag, done) => {
        expect(getLandmarkDoneState(pin('gs', { gsFlag }), s, new Set(), []).done).toBe(done);
    });

    it("marks a pin done automatically when a pack rule's condition is met", () => {
        const rules = [
            { id: 'statues', match: { label: 'Statue' }, collectedBy: { flag: 'statue_on' } },
        ];
        const statue = pin('st', { label: 'Statue' });
        expect(
            getLandmarkDoneState(statue, state({ flags: { statue_on: true } }), new Set(), rules),
        ).toEqual({ done: true, auto: true, manual: false });
        expect(
            getLandmarkDoneState(statue, state({ flags: { statue_on: false } }), new Set(), rules),
        ).toEqual({ done: false, auto: false, manual: false });
        expect(getLandmarkDoneState(statue, state(), new Set(['temple:st']), rules)).toEqual({
            done: true,
            auto: false,
            manual: true,
        });
    });

    /* Regression: rules got the raw pin, so a kind rule missed a pin the map draws as that kind */
    it('matches a kind rule against the kind the map draws a kind-less pin as', () => {
        const rules = [{ id: 'pois', match: { kind: 'poi' }, collectedBy: { flag: 'seen' } }];
        const seen = state({ flags: { seen: true } });
        expect(getLandmarkDoneState(pin('sign'), seen, new Set(), rules).done).toBe(true);
        const gate = pin('gate', { requiresObjective: 'open_gate' });
        expect(getLandmarkDoneState(gate, seen, new Set(), rules).done).toBe(false);
    });
});

describe('isLandmarkHidden', () => {
    it('matches a kind rule against the kind the map draws a kind-less pin as', () => {
        const rules = [{ id: 'entries', match: { kind: 'entry' }, hiddenWhen: { flag: 'night' } }];
        const night = state({ flags: { night: true } });
        expect(isLandmarkHidden(pin('door', { spoilerFree: true }), night, rules)).toBe(true);
        expect(isLandmarkHidden(pin('sign'), night, rules)).toBe(false);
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
