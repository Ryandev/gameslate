import { describe, expect, it } from 'vitest';
import type { BuiltGame, MapLandmark } from '../index.js';
import { builtLinkProblems, waysToNoMap } from './built-links.js';

type Pin = Partial<MapLandmark> & { id: string };
type Floors = Pick<BuiltGame, 'locations' | 'sharedLayers'>;

/** A build with these pins, by place and floor; a place of no floors has no map. */
const built = (places: Record<string, Pin[][]>, shared: Pin[] = []) =>
    ({
        locations: Object.fromEntries(
            Object.entries(places).map(([id, floors]) => [
                id,
                floors.length === 0
                    ? { name: id }
                    : { name: id, map: { layers: floors.map(landmarks => ({ landmarks })) } },
            ]),
        ),
        sharedLayers: shared.length > 0 ? [{ id: 'world', landmarks: shared }] : [],
    }) as unknown as Floors;
const link = (to: string) => ({ links: [{ label: 'Opens', to }] });
const exit = (id: string, more: Partial<MapLandmark>): Pin => ({ id, kind: 'exit', ...more });

describe('SUPPORT-54: where a link of the built maps leads', () => {
    it('says nothing of one to a pin of its own floor', () => {
        expect(
            builtLinkProblems(built({ a: [[{ id: 'switch', ...link('door') }, { id: 'door' }]] })),
        ).toEqual([]);
    });
    it.each([
        ['a place', 'b', 'a place: a way out names it in opensPlace'],
        ['a pin of another floor', 'upstairs', 'a pin of another floor'],
        ['nothing', 'gone', 'nothing in these maps'],
    ])('refuses one to %s', (_, to, why) => {
        const maps = built({ a: [[{ id: 'door', ...link(to) }], [{ id: 'upstairs' }]], b: [[]] });
        expect(builtLinkProblems(maps)).toEqual([
            `1 links in the built maps lead to no pin of their floor: "door" in a to "${to}" (${why})`,
        ]);
    });
    it('looks at the shared floors too', () => {
        expect(builtLinkProblems(built({}, [{ id: 'x', ...link('y') }])).join()).toContain(
            '"x" in world',
        );
    });
    it('names a few and counts the rest', () => {
        const pins = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, ...link('gone') }));
        const [said = ''] = builtLinkProblems(built({ a: [pins] }));
        expect(said).toMatch(/^8 links .*"p4".*; and 3 more$/);
        expect(said).not.toContain('"p5"');
    });
});

describe('SUPPORT-54: a way out to a place with no built map', () => {
    it('is said, by the place it opens or the one it is in', () => {
        const ways = [
            exit('w1', { opensPlace: 'gone' }),
            exit('w2', { area: 'bare' }),
            exit('w3', { opensPlace: 'b' }),
        ];
        expect(waysToNoMap(built({ a: [ways], b: [[]], bare: [] }))).toEqual([
            '2 ways out lead to a place with no built map: "w1" in a to "gone"; "w2" in a to "bare"',
        ]);
    });
    it('says nothing of a pin that is no way out, or a way out that names no place', () => {
        const chest: Pin = { id: 'c', kind: 'poi', area: 'gone' };
        expect(waysToNoMap(built({ a: [[chest, exit('w', {})]] }))).toEqual([]);
    });
});
