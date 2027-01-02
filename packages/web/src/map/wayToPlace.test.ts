import type { GameManifest, MapLandmark, PinRule } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { WAY_MANIFEST } from '../testing/wayMap.js';
import { wayToPlace } from './wayToPlace.js';

/* MAP-658: the shortest chain of exits from the player's place to another. */

const exit = (to: string, over: Partial<MapLandmark> = {}): MapLandmark =>
    pin(`to_${to}`, { kind: 'exit', opensPlace: to, ...over });

const mapsOf = (places: Record<string, MapLandmark[]>): GameManifest => ({
    ...WAY_MANIFEST,
    locations: Object.fromEntries(
        Object.entries(places).map(([id, pins]) => [id, { name: id, map: oneLayerMap(pins) }]),
    ),
});

const way = (
    places: Record<string, MapLandmark[]>,
    { flags = {}, pinRules = [] }: { flags?: Record<string, boolean>; pinRules?: PinRule[] } = {},
) =>
    wayToPlace(
        { manifest: mapsOf(places), state: state({ locationId: 'field', flags }), pinRules },
        { from: 'field', to: 'ranch' },
    );

describe('MAP-658: the way from the player to a place', () => {
    it('is none where no exits join the two', () => {
        expect(
            way({ field: [exit('road')], road: [exit('field')], ranch: [exit('road')] }),
        ).toEqual([]);
    });

    it('is the one chain there is, both ends included', () => {
        expect(way({ field: [exit('road')], road: [exit('ranch')], ranch: [] })).toEqual([
            'field',
            'road',
            'ranch',
        ]);
    });

    it('is the shortest of several, whichever is listed first', () => {
        const places = {
            field: [exit('hill'), exit('road')],
            hill: [exit('wood')],
            wood: [exit('ranch')],
            road: [exit('ranch')],
            ranch: [],
        };
        expect(way(places)).toEqual(['field', 'road', 'ranch']);
    });

    it('is, of two as short, the one whose exit is listed first', () => {
        const places = { hill: [exit('ranch')], road: [exit('ranch')], ranch: [] };
        expect(way({ field: [exit('hill'), exit('road')], ...places })[1]).toBe('hill');
        expect(way({ field: [exit('road'), exit('hill')], ...places })[1]).toBe('road');
    });

    it('goes round a loop once, and ends where the loop never gets there', () => {
        const loop = { field: [exit('road')], road: [exit('field'), exit('hill')] };
        expect(way({ ...loop, hill: [exit('road'), exit('ranch')], ranch: [] })).toEqual([
            'field',
            'road',
            'hill',
            'ranch',
        ]);
        expect(way({ ...loop, hill: [exit('field'), exit('road')], ranch: [] })).toEqual([]);
    });

    it('never uses an exit the plugin holds back, or says is not there, until it is', () => {
        const long = { hill: [exit('wood')], wood: [exit('ranch')], ranch: [] };
        const through = (secret: Partial<MapLandmark>, flags: Record<string, boolean>) =>
            way({ field: [exit('ranch', secret), exit('hill')], ...long }, { flags });
        expect(through({ revealWhen: { flag: 'found' } }, { found: false })).toHaveLength(4);
        expect(through({ revealWhen: { flag: 'found' } }, {})).toHaveLength(4);
        expect(through({ revealWhen: { flag: 'found' } }, { found: true })).toHaveLength(2);
        expect(through({ hiddenWhen: { flag: 'shut' } }, { shut: true })).toHaveLength(4);
        expect(through({ hiddenWhen: { flag: 'shut' } }, { shut: false })).toHaveLength(2);
    });

    it("holds an exit back by the plugin's own pin rule too", () => {
        const pinRules = [
            { id: 'secret_ways', match: { kind: 'exit' }, revealWhen: { flag: 'found' } },
        ] as unknown as PinRule[];
        const places = { field: [exit('ranch')], ranch: [] };
        expect(way(places, { pinRules, flags: { found: false } })).toEqual([]);
        expect(way(places, { pinRules, flags: { found: true } })).toEqual(['field', 'ranch']);
    });

    it.each([
        ['half way, not met, bars the exit there', 'road', { found: false }, 0],
        ['half way, met, lets it through', 'road', { found: true }, 3],
        ["of the player's own place bars no exit of another", 'field', { found: false }, 3],
    ] as const)('a pin rule %s', (_case, at, flags, steps) => {
        const pinRules = [
            { id: 'gate', match: { at, ids: ['to_ranch'] }, revealWhen: { flag: 'found' } },
        ] as unknown as PinRule[];
        const places = { field: [exit('road')], road: [exit('ranch')], ranch: [] };
        expect(way(places, { pinRules, flags })).toHaveLength(steps);
    });

    it('leaves out an exit a pin rule of its place says is not there, and only in that place', () => {
        const shutAt = (at: string) =>
            [
                { id: 'shut', match: { at, ids: ['to_ranch'] }, hiddenWhen: { flag: 'shut' } },
            ] as unknown as PinRule[];
        const places = { field: [exit('road')], road: [exit('ranch')], ranch: [] };
        expect(way(places, { pinRules: shutAt('road'), flags: { shut: true } })).toEqual([]);
        expect(way(places, { pinRules: shutAt('road'), flags: { shut: false } })).toHaveLength(3);
        expect(way(places, { pinRules: shutAt('field'), flags: { shut: true } })).toHaveLength(3);
    });

    it('may end at an exit that names only an area, and never goes on through one', () => {
        const byArea = (to: string) => exit(to, { opensPlace: undefined, area: to });
        expect(way({ field: [exit('road')], road: [byArea('ranch')], ranch: [] })).toHaveLength(3);
        expect(way({ field: [byArea('road')], road: [exit('ranch')], ranch: [] })).toEqual([]);
    });

    it('is none to the place the player is in, or before the game says where they are', () => {
        const maps = { manifest: WAY_MANIFEST, state: state(), pinRules: [] };
        expect(wayToPlace(maps, { from: 'field', to: 'ranch' })).toHaveLength(3);
        expect(wayToPlace(maps, { from: 'field', to: 'field' })).toEqual([]);
        expect(wayToPlace(maps, { from: undefined, to: 'ranch' })).toEqual([]);
    });
});
