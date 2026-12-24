import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { Condition, LocationMapConfig, Position3D } from '@gameslate/sdk';
import { useMapLayer } from './useMapLayer.js';
import { oneLayerMap, packData, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* SPOILERS-36, SPOILERS-40, SPOILERS-42: the floor the Map shows and the floors it lists. */

const UNLOCKED: Condition = { flag: 'unlocked' };
const RESCUED: Condition = { mission: 'rescue' };
const catalogue = packData({
    missions: [{ id: 'rescue', title: 'Rescue', group: 'main', done: { flag: 'rescued' } }],
}).catalogue;

function floorsOf(...reveals: Array<Condition | undefined>): LocationMapConfig {
    const map = oneLayerMap([]);
    const [base] = map.layers;
    if (!base) throw new Error('no layer');
    return {
        ...map,
        layers: reveals.map((revealWhen, i) => ({
            ...base,
            id: `f${i}`,
            name: `Floor ${i}`,
            revealWhen,
        })),
    };
}

type Layer = ReturnType<typeof useMapLayer>;

function mount(
    mapConfig: LocationMapConfig,
    flags: Record<string, boolean>,
    at: Position3D | null = null,
) {
    const gameState = state({ position: at, flags });
    const out: { current?: Layer } = {};
    function Probe() {
        out.current = useMapLayer({
            mapConfig,
            positionRef: { current: at },
            gameState,
            catalogue,
        });
        return null;
    }
    render(underSpoilers(<Probe />, scopeAt('left', { state: gameState, catalogue })));
    const get = (): Layer => {
        if (!out.current) throw new Error('not rendered');
        return out.current;
    };
    return get;
}

describe('useMapLayer', () => {
    it('SPOILERS-42: lists no floor when every one is left out and no position is known', () => {
        const layer = mount(floorsOf(UNLOCKED, UNLOCKED), {});
        expect(layer().floors).toEqual([]);
        expect(layer().activeLayer.name).toBe('');
    });

    it('SPOILERS-40: with no position, opens on a first floor whose mission is done', () => {
        const layer = mount(floorsOf(RESCUED, undefined), { rescued: true });
        expect(layer().activeLayer.id).toBe('f0');
        expect(layer().floors.map(f => f.id)).toEqual(['f0', 'f1']);
        expect(mount(floorsOf(RESCUED, undefined), {})().activeLayer.id).toBe('f1');
    });

    it('SPOILERS-36: a floor picked while none is listed is listed, and no other is named', () => {
        const layer = mount(floorsOf(UNLOCKED, UNLOCKED), {});
        act(() => layer().setManualLayerId('f1'));
        expect(layer().activeLayer.id).toBe('f1');
        expect(layer().floors.map(f => f.id)).toEqual(['f1']);
    });
});
