import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Condition, LocationMapConfig, Position3D } from '@mabelguide/sdk';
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

/* MAP-595, MAP-596: a floor change the hold put off is made when the hold ends, standing still. */
function heightMap(hysteresisMs: number): LocationMapConfig {
    const map = floorsOf(undefined, undefined);
    const [low, high] = map.layers;
    if (!low || !high) throw new Error('no layers');
    return {
        ...map,
        hysteresisMs,
        layers: [
            { ...low, priority: 0, yRange: [-10, 0] },
            { ...high, priority: 1, yRange: [1, 10] },
        ],
    };
}

function mountMoving(mapConfig: LocationMapConfig) {
    const position = { current: { x: 0, y: -5, z: 0, headingDeg: 0 } as Position3D | null };
    const out: { current?: Layer } = {};
    const gameState = state({});
    function Probe(p: { y: number }) {
        out.current = useMapLayer({ mapConfig, positionRef: position, yCoord: p.y, gameState });
        return null;
    }
    const under = (y: number) => underSpoilers(<Probe y={y} />, scopeAt('left'));
    const view = render(under(-5));
    return {
        shown: () => out.current?.playerLayer.id,
        moveUp: () => {
            position.current = { x: 0, y: 5, z: 0, headingDeg: 0 };
            view.rerender(under(5));
        },
    };
}

describe('useMapLayer hold', () => {
    afterEach(() => vi.useRealTimers());

    it('MAP-596: with the clock stepped, the held floor changes when the hold ends', () => {
        vi.useFakeTimers();
        const view = mountMoving(heightMap(500));
        expect(view.shown()).toBe('f0');
        view.moveUp();
        expect(view.shown()).toBe('f0');
        act(() => void vi.advanceTimersByTime(499));
        expect(view.shown()).toBe('f0');
        act(() => void vi.advanceTimersByTime(2));
        expect(view.shown()).toBe('f1');
    });

    it('MAP-596: on the real clock too', async () => {
        const view = mountMoving(heightMap(60));
        view.moveUp();
        expect(view.shown()).toBe('f0');
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 150));
        });
        expect(view.shown()).toBe('f1');
    });
});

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

    it('MAP-639: a floor named on arrival that the level holds back is not opened while another floor is', () => {
        const layer = mount(floorsOf(undefined, UNLOCKED), {});
        act(() => layer().setManualLayerId('f1'));
        expect(layer().activeLayer.id).toBe('f0');
        const open = mount(floorsOf(undefined, UNLOCKED), { unlocked: true });
        act(() => open().setManualLayerId('f1'));
        expect(open().activeLayer.id).toBe('f1');
    });

    it('SPOILERS-36: a floor picked while none is listed is listed, and no other is named', () => {
        const layer = mount(floorsOf(UNLOCKED, UNLOCKED), {});
        act(() => layer().setManualLayerId('f1'));
        expect(layer().activeLayer.id).toBe('f1');
        expect(layer().floors.map(f => f.id)).toEqual(['f1']);
    });
});
