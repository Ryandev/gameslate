import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@gameslate/sdk';
import { MapPanel } from './map/MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-76 (#782): the chip of a pin shown on the map (Show on map from another area): Next's
 * own pin says the step's title, any other held-back pin a word, never "?" nor the pin's name. */

const TITLE = 'Find the Gravity Boots';
const NAME = 'Boots Alcove';
const here = state({ position: null, locationId: 'cellar', flags: { seen: false } });
const boots = pin('ex_1', { label: NAME, world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const lair = pin('lair', { label: 'Hidden Lair', world: [9, 0, 9], revealWhen: { flag: 'seen' } });
const map = oneLayerMap([boots, lair]);
const LEVELS: SpoilerLevel[] = ['found', 'left'];

describe('SPOILERS-76: the chip of a pin shown on the map', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const chipOf = (level: SpoilerLevel, shown: string, nextPlace = 'cellar') => {
        const m = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        locationId: 'cellar',
                        nextPinId: nextPlace === 'cellar' ? 'ex_1' : null,
                        nextStepTitle: nextPlace === 'cellar' ? TITLE : null,
                        spotlight: { target: { landmarkId: shown }, seq: 1 },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        );
        return m.container.querySelector('.wayfind-title-txt')?.textContent;
    };

    it.each(LEVELS)("%s: Next's pin says the step's title, nowhere the pin's name", level => {
        expect(chipOf(level, 'ex_1')).toBe(TITLE);
    });

    it.each(LEVELS)('%s: any other held-back pin says a word, no "?" and no name', level => {
        expect(chipOf(level, 'lair')).toBe('Shown on the map');
        expect(chipOf(level, 'ex_1', 'temple')).toBe('Shown on the map');
    });

    it("Everything: the pin's own name", () => {
        expect(chipOf('all', 'ex_1')).toBe(NAME);
    });
});
