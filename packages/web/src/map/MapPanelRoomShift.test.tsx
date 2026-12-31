import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationMapConfig, Position3D } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import type { NudgeCardState } from './map-types.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, state } from '../testing/fixtures.js';

/* MAP-624 (#1169): the nudge card's "N m" is from the player as a world point, where a floor shifts
 * its rooms: room 7 lies 1000 along, and the player is at its (5, 0), the world's (1005, 0). */

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>';
const map: LocationMapConfig = (() => {
    const base = oneLayerMap([]);
    const [layer] = base.layers;
    if (!layer) throw new Error('no layer');
    return { ...base, layers: [{ ...layer, rooms: [7, 8], roomShift: { '7': [1000, 0] } }] };
})();
const card: NudgeCardState = {
    title: 'Nudge',
    text: 'Head on.',
    loading: false,
    tier: 1,
    actions: [
        {
            kind: 'waypoint',
            id: 'w1',
            label: 'Door',
            targetName: 'Door',
            landmarkId: 'door',
            world: [1055, 0, 0],
            layerId: 'f1',
        },
    ],
};
const at = (roomId: number): Position3D => ({ x: 5, y: 0, z: 0, headingDeg: 0, roomId });

describe('MAP-624: the nudge card says how far from the player as a world point', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(SVG, { status: 200 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const distance = (roomId: number) => {
        const { container } = render(
            <MapPanel
                {...props({
                    mapConfig: map,
                    positionRef: { current: at(roomId) },
                    gameState: state({ position: at(roomId) }),
                    unitsPerMeter: 10,
                    nudgeCard: card,
                })}
            />,
        );
        return container.querySelector('.wp-chip-dist')?.textContent ?? null;
    };

    it('is from the shifted spot, not the room-unit one', () => {
        expect(distance(7)).toBe('5m');
    });

    it('says nothing from a room the table lacks', () => {
        expect(distance(8)).toBeNull();
    });
});
