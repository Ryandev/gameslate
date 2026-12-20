import { describe, expect, it } from 'vitest';
import { partnerHue, partnerLabel, partnersOnMap, PARTNER_HUES } from './partners.js';

const at = (x: number, y: number, z: number, headingDeg?: number) => ({
    x,
    y,
    z,
    ...(headingDeg === undefined ? {} : { headingDeg }),
});

describe('partnersOnMap (COOP-05)', () => {
    const floor = { yRange: [0, 10] as [number, number] };

    it.each<[string, Parameters<typeof partnersOnMap>[0], number[]]>([
        ['none in the state', undefined, []],
        ['one here', [{ player: 2, locationId: 'e1m1', position: at(1, 2, 3, 90) }], [2]],
        ['one on another level', [{ player: 2, locationId: 'e1m2', position: at(1, 2, 3) }], []],
        ['one with a place and no position', [{ player: 3, locationId: 'e1m1' }], []],
        ['one nowhere', [{ player: 4 }], []],
        [
            'two here and one elsewhere',
            [
                { player: 2, locationId: 'e1m1', position: at(1, 2, 3) },
                { player: 3, locationId: 'e1m9', position: at(1, 2, 3) },
                { player: 4, locationId: 'e1m1', position: at(5, 6, 7) },
            ],
            [2, 4],
        ],
    ])('%s', (_name, partners, drawn) => {
        expect(partnersOnMap(partners, 'e1m1', floor, 1).map(p => p.player)).toEqual(drawn);
    });

    it('keeps where they stand and which way they face, and no heading when the game gives none', () => {
        const drawn = partnersOnMap(
            [
                { player: 2, locationId: 'e1m1', position: at(1, 2, 3, 90) },
                { player: 3, locationId: 'e1m1', position: at(4, 5, 6) },
            ],
            'e1m1',
            floor,
            1,
        );
        expect(drawn).toEqual([
            { player: 2, x: 1, y: 2, z: 3, headingDeg: 90 },
            { player: 3, x: 4, y: 5, z: 6 },
        ]);
    });

    it('on a map with floors, only the partners at the shown floor height', () => {
        const partners = [
            { player: 2, locationId: 'e1m1', position: at(0, 5, 0) },
            { player: 3, locationId: 'e1m1', position: at(0, 40, 0) },
        ];
        expect(partnersOnMap(partners, 'e1m1', floor, 2).map(p => p.player)).toEqual([2]);
        expect(partnersOnMap(partners, 'e1m1', floor, 1).map(p => p.player)).toEqual([2, 3]);
        /* a floor with no height range can't tell them apart: all of them */
        expect(partnersOnMap(partners, 'e1m1', {}, 2).map(p => p.player)).toEqual([2, 3]);
    });
});

describe('partner colours and names (COOP-05, COOP-02)', () => {
    it('Player 2 takes the first colour, each next player the next, around the theme', () => {
        expect([2, 3, 4, 5, 6].map(partnerHue)).toEqual([1, 2, 3, 4, 1]);
        expect(partnerHue(2 + PARTNER_HUES)).toBe(1);
    });

    it('a partner is named by their number', () => {
        expect(partnerLabel(3)).toBe('Player 3');
    });
});
