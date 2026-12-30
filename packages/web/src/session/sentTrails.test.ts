import type { MapTrail } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { createSentTrails, ownTrail, trailHeard } from './sentTrails.js';

const to = (x: number): MapTrail => ({ label: 'Wayfind', waypoints: [{ world: [x, 0, 0] }] });

describe('whose a route from the PC is (MAP-602)', () => {
    it('its own echo, with its keys in any order and unset ones dropped', () => {
        const sent = createSentTrails();
        sent.sent({ waypoints: [{ world: [1, 0, 0], layerId: undefined }], label: 'Wayfind' });
        expect(sent.heard(to(1))).toBe('own');
    });

    it('is heard once: the same route again is another screen asking for it', () => {
        const sent = createSentTrails();
        sent.sent(to(1));
        expect(sent.heard(to(1))).toBe('own');
        expect(sent.heard(to(1))).toBe('another screen');
    });

    it("another screen's between two of its own is that screen's, and its older one is overtaken", () => {
        const sent = createSentTrails();
        sent.sent(null);
        sent.sent(to(1));
        expect([sent.heard(null), sent.heard(to(2)), sent.heard(to(1))]).toEqual([
            'overtaken',
            'another screen',
            'own',
        ]);
    });

    it('one the PC refused (past the bounds) or never answered (an old link) is not waited for', () => {
        const sent = createSentTrails();
        sent.sent({ label: 'x'.repeat(100_000), waypoints: [] });
        sent.sent(to(1));
        expect(sent.heard(to(1))).toBe('own');
        sent.sent(to(2));
        sent.forget();
        expect(sent.heard(to(2))).toBe('another screen');
    });
});

describe('the route shown after the PC told of one (MAP-602)', () => {
    const own = ownTrail(to(1))(null);

    it('its own, already up, stays as it is: not shown again', () => {
        expect(trailHeard(own, to(1), 'own')).toBe(own);
        /* a new link tells the route that is on */
        expect(trailHeard(own, to(1), 'another screen')).toBe(own);
        expect(trailHeard(own, null, 'overtaken')).toBe(own);
    });

    it("another screen's replaces it and is marked; its own over that one is not", () => {
        const theirs = trailHeard(own, to(2), 'another screen');
        expect(theirs).toEqual({ trail: to(2), seq: 2, fromAnotherScreen: true });
        expect(trailHeard(theirs, to(1), 'own')).toEqual({ trail: to(1), seq: 3 });
        /* asked for again there: shown again */
        expect(trailHeard(theirs, to(2), 'another screen')?.seq).toBe(3);
    });
});
