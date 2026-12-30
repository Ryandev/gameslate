import { describe, expect, it } from 'vitest';
import { guardNotNull, type SpoilerLevel } from '@mabelguide/sdk';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { mapPieceKeptBack } from './mapPiece.js';

/* MISSIONS-61 with MAP-511 (#794, #811): a row's piece of map is kept back where the Map would
 * hold its pin back: a pin that opens a place is in that place, with nothing set by the plugin. */

const here = state({ position: null, locationId: 'meadow' });
const [layer] = oneLayerMap([]).layers;
guardNotNull(layer, 'the fixture has a floor');

const kept = (lm: ReturnType<typeof pin>, level: SpoilerLevel, visited: string[] = []) =>
    mapPieceKeptBack(
        { lm, layer, locationId: 'meadow' },
        {
            scope: scopeAt(level, { state: here, visited, here: 'meadow' }),
            state: here,
            pinRules: [],
            ctx: {},
            done: true,
        },
    );

describe('MISSIONS-61: the piece around a pin that opens a place', () => {
    const door = pin('door', { opensPlace: 'cave', label: 'Cave' });
    const exit = pin('exit', { kind: 'exit', opensPlace: 'cave', label: 'Cave mouth' });

    it('is kept back until the place it opens is visited, and not at Everything', () => {
        expect(kept(door, 'left')).toBe(true);
        expect(kept(door, 'left', ['cave'])).toBe(false);
        expect(kept(door, 'all')).toBe(false);
    });

    it('is not kept back by an exit, which keeps the rule it has', () => {
        expect(kept(exit, 'left')).toBe(false);
    });
});

describe('MAP-581: the piece around a pin on a layer with drawnWhen', () => {
    it('is kept back at every level, Everything too: the whole picture draws both forms of a mark', () => {
        const drawn = { ...layer, drawnWhen: { door_open: { flag: 'doorOpen' } } };
        const at = (level: SpoilerLevel) =>
            mapPieceKeptBack(
                { lm: pin('door', {}), layer: drawn, locationId: 'meadow' },
                {
                    scope: scopeAt(level, { state: here, visited: ['meadow'], here: 'meadow' }),
                    state: here,
                    pinRules: [],
                    ctx: {},
                    done: true,
                },
            );
        expect([at('found'), at('left'), at('all')]).toEqual([true, true, true]);
        expect(kept(pin('door', {}), 'all')).toBe(false);
    });
});
