import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-512, MAP-515 with MAP-504 (#794, #813): a numbered pin that opens a place keeps its square
 * and its whole name, and where it is the player's own place the name says so. */

const here = state({ position: null, locationId: 'meadow' });
const numberedDoor = pin('door', {
    label: 'Sacred Meadow',
    world: [30, 0, 30],
    opensPlace: 'meadow',
    requiresObjective: 'o3',
} as never);

describe('MAP-515: a numbered pin of a place', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const draw = (at: string) => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'world',
                        gameState: here,
                        mapConfig: oneLayerMap([numberedDoor]),
                        activeObjectiveIds: new Set(['o3']),
                        activeObjectives: [{ id: 'o3', label: '3. Find the meadow' }],
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    })}
                />,
                scopeAt('all', { state: here, here: at }),
            ),
        );
        return r.container.querySelector<HTMLElement>('button.map-landmark');
    };

    it("is the player's own place: a square, and its name says it is where they are", () => {
        const button = draw('meadow');
        expect(button?.querySelector('.number-square')?.textContent).toBe('3');
        expect(button?.classList.contains('is-here-pin')).toBe(true);
        expect(button?.getAttribute('aria-label')).toBe(
            '3. Find the meadow, not done, you are here',
        );
    });

    it('is another place: a square and its numbered name, with no "you are here"', () => {
        const button = draw('mountain');
        expect(button?.querySelector('.number-square')?.textContent).toBe('3');
        expect(button?.getAttribute('aria-label')).not.toContain('you are here');
    });
});
