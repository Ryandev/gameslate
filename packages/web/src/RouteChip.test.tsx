import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@mabelguide/sdk';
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
    /* Next is `ex_1` of `nextPlace`; the Map shows the cellar */
    const bannerOf = (level: SpoilerLevel, shown: string, nextPlace: string | null = 'cellar') =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        locationId: 'cellar',
                        nextPinId: nextPlace ? 'ex_1' : null,
                        nextStepTitle: nextPlace ? TITLE : null,
                        nextPlaceId: nextPlace,
                        spotlight: { target: { landmarkId: shown, label: NAME }, seq: 1 },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        ).container;
    const chipOf = (...a: Parameters<typeof bannerOf>) =>
        bannerOf(...a).querySelector('.wayfind-title-txt')?.textContent;

    it.each(LEVELS)("%s: Next's pin says the step's title, nowhere the pin's name", level => {
        const c = bannerOf(level, 'ex_1');
        expect(c.querySelector('.wayfind-title-txt')?.textContent).toBe(TITLE);
        /* the whole chip: its text, its attributes, its buttons' labels */
        const chip = c.querySelector('.wayfind-title-txt')?.parentElement ?? c;
        const attrs = [chip, ...chip.querySelectorAll('*')].flatMap(e => [
            e.getAttribute('title'),
            e.getAttribute('aria-label'),
        ]);
        const all = [chip.textContent, ...attrs].join('|');
        expect(all).not.toContain(NAME);
        expect(all).not.toContain('?');
        expect(c.textContent).not.toContain(NAME);
    });

    it.each(LEVELS)('%s: any other held-back pin says a word, no "?" and no name', level => {
        expect(chipOf(level, 'lair')).toBe('Shown on the map');
        /* Next is the same id in another place: not this pin */
        expect(chipOf(level, 'ex_1', 'temple')).toBe('Shown on the map');
        /* Next shows nothing (the step is held back or has no pin) */
        expect(chipOf(level, 'ex_1', null)).toBe('Shown on the map');
        expect(bannerOf(level, 'lair').textContent).not.toContain('Hidden Lair');
    });

    it("Everything: the pin's own name", () => {
        expect(chipOf('all', 'ex_1')).toBe(NAME);
    });

    it('a map that cannot name the pin yet says "Pinned Location", not the label that came', () => {
        const c = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        locationId: 'cellar',
                        spotlight: { target: { landmarkId: 'nowhere' }, seq: 1 },
                    })}
                />,
                scopeAt('left', { state: here }),
            ),
        ).container;
        expect(c.querySelector('.wayfind-title-txt')?.textContent).toBe('Pinned Location');
    });
});
