import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap } from './testing/fixtures.js';
import { stubFloorWidths } from './testing/floorWidths.js';

/* The map panel mounted in jsdom: what it does on arrival, before any interaction. */

function twoFloors() {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return { ...map, layers: [layer, { ...layer, id: 'f2', name: 'f2' }] };
}

/* Map Options open and close as the app's shell does it: the panel asks, the owner toggles */
function OptionsHarness({ openAtStart }: { openAtStart: boolean }) {
    const [open, setOpen] = useState(openAtStart);
    return (
        <MapPanel
            {...props({
                optionsOpen: open,
                onToggleOptions: () => setOpen(o => !o),
                getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
            })}
        />
    );
}

describe('MapPanel on arrival', () => {
    beforeEach(() => {
        /* the floorplan SVG isn't needed here; a failed fetch leaves the raw map */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('MAP-01: names the place under its floor buttons (the maintainer, 2026-12-09)', () => {
        const r = render(
            <MapPanel
                {...props({ mapConfig: twoFloors(), place: { title: 'Street', lastPlayed: true } })}
            />,
        );
        expect(
            r.container.querySelector('.map-floors-and-place ~ .map-place-row .map-place-caption')
                ?.textContent,
        ).toBe('Last played · Street');
    });

    it('MAP-37, MAP-38: floor buttons show a floor`s own level, the caption the level above it', () => {
        const map = twoFloors();
        const [a, b] = map.layers;
        if (!a || !b) throw new Error('no floors');
        const layers = [
            {
                ...a,
                name: 'Wine Cellar - Gallows',
                levels: ['Lea Monde', 'Wine Cellar', 'Gallows'],
            },
            { ...b, name: 'Wine Cellar - Vault', levels: ['Lea Monde', 'Wine Cellar', 'Vault'] },
        ];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: { ...map, layers },
                    place: { title: 'Wine Cellar', lastPlayed: false },
                })}
            />,
        );
        const buttons = [...r.container.querySelectorAll('button.fl-btn')];
        const caption = r.container.querySelector('.map-place-caption')?.textContent;
        expect(buttons.map(x => x.textContent)).toEqual(['Gallows', 'Vault']);
        expect(caption).toBe('Wine Cellar');
        /* no level is said twice on the screen: the caption names none of the buttons */
    });

    it('MAP-37: a place with one floor has no buttons, and its caption is its own name', () => {
        const map = oneLayerMap([]);
        const [a] = map.layers;
        if (!a) throw new Error('no floor');
        const layers = [{ ...a, levels: ['Knee-Deep in the Dead', 'Hangar'] }];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: { ...map, layers },
                    place: { title: 'Hangar', lastPlayed: false },
                })}
            />,
        );
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Hangar');
    });

    it('MAP-37: the caption follows the floor shown when floors sit in different levels', () => {
        const map = twoFloors();
        const [a, b] = map.layers;
        if (!a || !b) throw new Error('no floors');
        const layers = [
            { ...a, levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] },
            { ...b, levels: ['Lea Monde', 'Chapel', 'Nave'] },
        ];
        const r = render(<MapPanel {...props({ mapConfig: { ...map, layers } })} />);
        const caption = () => r.container.querySelector('.map-place-caption')?.textContent;
        expect(caption()).toBe('Wine Cellar');
        act(() => {
            r.container.querySelectorAll<HTMLElement>('button.fl-btn')[1]?.click();
        });
        expect(caption()).toBe('Chapel');
    });

    it('MAP-09: with no floor buttons, names the place in their corner, not a row below', () => {
        const r = render(
            <MapPanel {...props({ place: { title: 'Street', lastPlayed: false } })} />,
        );
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        expect(
            r.container.querySelector('.map-floors-and-place > .map-place-caption')?.textContent,
        ).toBe('Street');
        expect(r.container.querySelector('.map-place-row')).toBeNull();
    });

    it('MAP-06: shows floor buttons only when there is more than one floor', () => {
        const one = render(<MapPanel {...props()} />);
        expect(one.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect([...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent)).toEqual([
            'f1',
            'f2',
        ]);
    });

    it('MAP-16: with no room for the floor buttons, a floor chosen in the dropdown is shown', () => {
        stubFloorWidths({ rowPx: 900, roomPx: 200 });
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        const select = r.container.querySelector<HTMLSelectElement>('select.fl-select');
        if (!select) throw new Error('no floor dropdown');
        expect(select.value).toBe('f1');
        act(() => {
            select.value = 'f2';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(select.value).toBe('f2');
        expect(r.container.querySelector('.map-img')?.getAttribute('alt')).toBe('f2');
        /* the place name stays under it (MAP-01) */
        expect(r.container.querySelector('.map-place-row .map-place-caption')).not.toBeNull();
    });

    /* Regression (review): the stage took a tap on the floor dropdown for a tap on the map, so
     * opening the dropdown closed whatever card was open (the stage skipped only buttons) */
    it('MAP-16: tapping the floor dropdown leaves an open card open', () => {
        stubFloorWidths({ rowPx: 900, roomPx: 200 });
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        r.click(r.container.querySelector<HTMLElement>('button[aria-label="Note"]') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        const select = r.container.querySelector('select.fl-select');
        if (!select) throw new Error('no floor dropdown');
        act(() => {
            select.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
    });

    /* Regression (2026-12-18): a pin's card opened beside Map Options, which stayed open over the
     * route banner's "Clear route" (ui:demo's live-marker step timed out on it) */
    it("MAP-34: opening a pin's card closes Map Options", () => {
        const r = render(<OptionsHarness openAtStart />);
        expect(r.container.querySelector('.panel-config-pop')).not.toBeNull();
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(r.container.querySelector('.panel-config-pop')).toBeNull();
    });

    it("MAP-34: opening a pin's card with Map Options closed leaves them closed", () => {
        const r = render(<OptionsHarness openAtStart={false} />);
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(r.container.querySelector('.panel-config-pop')).toBeNull();
    });

    /* Regression (MapPanel split, #11): the new-place reset ran after the spotlight focus and
     * zoomed straight back out, so "On Map" opened the whole map instead of the objective. */
    it('opens zoomed in on a spotlight that was set before it mounted', async () => {
        const r = render(
            <MapPanel
                {...props({ spotlight: { target: { landmarkId: 'target', label: 'T' }, seq: 1 } })}
            />,
        );
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).toMatch(/\bis-zoomed\b/);
    });

    it('opens on the whole map without one', async () => {
        const r = render(<MapPanel {...props()} />);
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).not.toMatch(/\bis-zoomed\b/);
    });
});
