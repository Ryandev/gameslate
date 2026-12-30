import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLandmark } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-560, MAP-561 (#839): an exit whose tap opens a map reads as one at a glance, by more than
 * colour, and its name splits where the shorter form leaves "Exit to " out. */

const here = state({ position: null, locationId: 'meadow' });
const exit = (id: string, over: Partial<MapLandmark> = {}) =>
    pin(id, { kind: 'exit', label: id, world: [30, 0, 30], ...over } as never);

describe('an exit that opens a map', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const draw = (pins: MapLandmark[], hasMap: (id: string) => boolean = () => true) => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'meadow',
                        gameState: here,
                        mapConfig: oneLayerMap(pins),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        openPlace: { hasMap, open: () => undefined },
                    })}
                />,
                scopeAt('all', { state: here, here: 'meadow' }),
            ),
        );
        return (label: string) =>
            [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(b =>
                b.textContent?.includes(label),
            );
    };

    it('MAP-560: carries the opens-map class and an arrow badge, which one that opens nothing lacks', () => {
        const find = draw([
            exit('Exit to Clock Town', { opensPlace: 'town' }),
            exit('Hole to a grotto', { world: [60, 0, 60] }),
        ]);
        const gate = find('Exit to Clock Town');
        const hole = find('Hole to a grotto');
        expect(gate?.classList.contains('opens-map')).toBe(true);
        expect(gate?.querySelector('.opens-map-badge')).not.toBeNull();
        expect(hole?.classList.contains('opens-map')).toBe(false);
        expect(hole?.querySelector('.opens-map-badge')).toBeNull();
    });

    it('MAP-560: an exit to a place with no map opens nothing and has no badge', () => {
        const find = draw([exit('Exit to Clock Town', { opensPlace: 'town' })], () => false);
        const gate = find('Exit to Clock Town');
        expect(gate?.classList.contains('opens-map')).toBe(false);
        expect(gate?.querySelector('.opens-map-badge')).toBeNull();
    });

    it('MAP-561: puts "Exit to " in a span of its own, and the words still read whole', () => {
        const gate = draw([exit('Exit to Clock Town', { opensPlace: 'town' })])('Exit to');
        expect(gate?.querySelector('.exit-to')?.textContent).toBe('Exit to ');
        expect(gate?.querySelector('.landmark-tag')?.textContent).toBe('Exit to Clock Town');
    });

    it('MAP-561: a name without "Exit to " has no span', () => {
        const gate = draw([exit('Clock Town', { opensPlace: 'town' })])('Clock Town');
        expect(gate?.classList.contains('opens-map')).toBe(true);
        expect(gate?.querySelector('.exit-to')).toBeNull();
    });
});
