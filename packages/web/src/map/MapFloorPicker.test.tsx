import { act } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapFloorPicker } from './MapFloorPicker.js';
import { watchFloorsFitByLayout, type FloorsFitWatcher } from '../hooks/useFloorsFit.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* A place's floors as buttons or as a dropdown, whichever fits (MAP-15, MAP-16). */

function floors(...names: string[]): MapLayer[] {
    const [layer] = oneLayerMap([]).layers;
    if (!layer) throw new Error('no layer');
    return names.map((name, i) => ({ ...layer, id: `f${i + 1}`, name }));
}

const CELLAR = floors('Wine Cellar - East Wing', 'Wine Cellar - Stairs', 'Wine Cellar - Vault');

/* answers once, as the layout would on mounting */
const answer =
    (fits: boolean): FloorsFitWatcher =>
    (_, onChange) => {
        onChange(fits);
        return () => undefined;
    };

function picker(fits: boolean | FloorsFitWatcher, onSelectFloor = vi.fn(), list = CELLAR) {
    const r = render(
        <MapFloorPicker
            floors={list}
            activeFloorId="f2"
            onSelectFloor={onSelectFloor}
            placeTitle="Wine Cellar"
            watchFit={typeof fits === 'boolean' ? answer(fits) : fits}
        />,
    );
    const buttons = () => [...r.container.querySelectorAll<HTMLButtonElement>('button.fl-btn')];
    const select = () => r.container.querySelector<HTMLSelectElement>('select.fl-select');
    return { ...r, buttons, select, onSelectFloor };
}

describe('MapFloorPicker', () => {
    it('MAP-15: the buttons drop the place name, keeping the full name as the tooltip', () => {
        const r = picker(true);
        expect(r.buttons().map(b => b.textContent)).toEqual(['East Wing', 'Stairs', 'Vault']);
        expect(r.buttons().map(b => b.title)).toEqual(CELLAR.map(f => f.name));
    });

    it('MAP-37: a floor that gives levels has its whole list as the tooltip', () => {
        const list = floors('a', 'b').map((f, i) => ({
            ...f,
            levels: ['Lea Monde', 'Wine Cellar', i ? 'Vault' : 'Gallows'],
        }));
        const r = picker(true, vi.fn(), list);
        expect(r.buttons().map(b => b.textContent)).toEqual(['Gallows', 'Vault']);
        expect(r.buttons().map(b => b.title)).toEqual([
            'Lea Monde › Wine Cellar › Gallows',
            'Lea Monde › Wine Cellar › Vault',
        ]);
    });

    it('MAP-15: a floor whose button shows its whole name has no tooltip', () => {
        const r = picker(true, vi.fn(), floors('Floor 1', 'Floor 2'));
        expect(r.buttons().map(b => b.getAttribute('title'))).toEqual([null, null]);
    });

    it('MAP-16: where the floors fit, a button each, the shown floor marked (MAP-03)', () => {
        const r = picker(true);
        expect(r.select()).toBeNull();
        expect(r.buttons()).toHaveLength(3);
        expect(r.container.querySelector('button.fl-btn.active')?.textContent).toBe('Stairs');
    });

    it('MAP-16: each button is a tab, the shown floor the selected one, as the dropdown says', () => {
        const r = picker(true);
        expect(r.buttons().map(b => b.getAttribute('role'))).toEqual(['tab', 'tab', 'tab']);
        expect(r.buttons().map(b => b.getAttribute('aria-selected'))).toEqual([
            'false',
            'true',
            'false',
        ]);
    });

    it('MAP-16: where they do not, one dropdown listing every floor, showing the current one', () => {
        const r = picker(false);
        expect(r.buttons()).toHaveLength(0);
        const select = r.select();
        expect([...(select?.options ?? [])].map(o => o.textContent)).toEqual([
            'East Wing',
            'Stairs',
            'Vault',
        ]);
        expect(select?.value).toBe('f2');
        expect(select?.className).toMatch(/\bactive\b/);
        expect(select?.getAttribute('aria-label')).toBe('Map floor');
    });

    it('MAP-16: choosing a floor in the dropdown selects it', () => {
        const r = picker(false);
        const select = r.select();
        if (!select) throw new Error('no dropdown');
        act(() => {
            select.value = 'f3';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(r.onSelectFloor).toHaveBeenCalledWith('f3');
    });

    it('MAP-16: switches between the two as the room changes', () => {
        let report: (fits: boolean) => void = () => undefined;
        const r = picker((_, onChange) => {
            report = onChange;
            onChange(true);
            return () => undefined;
        });
        expect(r.buttons()).toHaveLength(3);
        act(() => report(false));
        expect(r.select()).not.toBeNull();
        act(() => report(true));
        expect(r.select()).toBeNull();
    });

    it('MAP-16: measures again when the floors change', () => {
        const watch = vi.fn<FloorsFitWatcher>(() => () => undefined);
        const r = picker(watch);
        r.rerender(
            <MapFloorPicker
                floors={floors('A', 'B')}
                activeFloorId="f1"
                onSelectFloor={vi.fn()}
                placeTitle="Wine Cellar"
                watchFit={watch}
            />,
        );
        expect(watch).toHaveBeenCalledTimes(2);
    });
});

describe('watchFloorsFitByLayout', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-16: compares the one-line row with the room, unrounded, again on a resize of either', () => {
        const observed: Element[] = [];
        let resized = () => undefined as void;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(cb: () => void) {
                    resized = cb;
                }
                observe(el: Element) {
                    observed.push(el);
                }
                disconnect() {
                    observed.length = 0;
                }
            },
        );
        const space = document.createElement('div');
        const row = document.createElement('div');
        let roomPx = 400;
        space.getBoundingClientRect = () => new DOMRect(0, 0, roomPx, 30);
        row.getBoundingClientRect = () => new DOMRect(0, 0, 300.4, 30);
        const seen: boolean[] = [];
        const stop = watchFloorsFitByLayout({ space, row }, fits => seen.push(fits));
        expect(observed).toEqual([space, row]);
        roomPx = 299;
        resized();
        /* unrounded: 300.4 px of buttons don't fit 300 px (rounded widths said they did) */
        roomPx = 300;
        window.dispatchEvent(new Event('orientationchange'));
        roomPx = 300.4;
        window.dispatchEvent(new Event('resize'));
        expect(seen).toEqual([true, false, false, true]);
        stop();
        expect(observed).toEqual([]);
        window.dispatchEvent(new Event('resize'));
        expect(seen).toHaveLength(4);
    });
});
