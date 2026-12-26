import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer, NextGoal } from '@gameslate/sdk';
import { MapFloorPicker } from './MapFloorPicker.js';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import type { FloorsFitWatcher } from '../hooks/useFloorsFit.js';

/* #689, MAP-461 to MAP-465: where Next is when it is on another floor or in the next place. */

const [base] = oneLayerMap([]).layers;
if (!base) throw new Error('no layer');
const FLOORS: MapLayer[] = ['Cellar', 'Hall', 'Tower'].map((name, i) => ({
    ...base,
    id: `f${i + 1}`,
    name,
}));

const answer =
    (fits: boolean): FloorsFitWatcher =>
    (_, onChange) => {
        onChange(fits);
        return () => undefined;
    };

function picker(fits: boolean, nextFloorId?: string) {
    return render(
        <MapFloorPicker
            floors={FLOORS}
            activeFloorId="f2"
            onSelectFloor={vi.fn()}
            placeTitle="Castle"
            watchFit={answer(fits)}
            nextFloorId={nextFloorId}
        />,
    );
}

describe('MAP-461: the floor control marks the floor that holds Next', () => {
    it('gives the one button the class, and changes nothing else about the buttons', () => {
        const plain = picker(true);
        const next = picker(true, 'f3');
        const names = (c: HTMLElement) =>
            [...c.querySelectorAll<HTMLElement>('button.fl-btn')].map(b => [
                b.textContent,
                b.title,
                b.getAttribute('aria-label'),
            ]);
        expect(names(next.container)).toEqual(names(plain.container));
        const marked = [...next.container.querySelectorAll('button.fl-btn.is-next-floor')];
        expect(marked.map(b => b.textContent)).toEqual(['Tower']);
        expect(plain.container.querySelectorAll('.is-next-floor')).toHaveLength(0);
    });

    it('marks the dropdown and the option of that floor alone', () => {
        const r = picker(false, 'f1');
        expect(r.container.querySelector('select.fl-select')?.classList).toContain('is-next-floor');
        const opts = [...r.container.querySelectorAll('option')];
        expect(opts.map(o => o.getAttribute('data-next-floor'))).toEqual(['true', null, null]);
        expect(picker(false).container.querySelector('.is-next-floor')).toBeNull();
    });

    it('draws the ring’s line in the accent for the buttons and the dropdown (MAP-465)', () => {
        const css = readFileSync(resolve(process.cwd(), 'packages/web/src/styles.css'), 'utf8');
        const rule = /\.fl-btn\.is-next-floor,\s*\.fl-select\.is-next-floor\s*\{([^}]*)\}/.exec(
            css,
        );
        expect(rule?.[1]).toMatch(/0 0 0 2px var\(--accent\)/);
        expect(rule?.[1]).toMatch(/0 0 0 3px rgba\(24, 23, 21, 0\.55\)/);
    });
});

const goal = (locationId: string, pinId: string): NextGoal => ({ locationId, pinId });

function panel(
    over: Partial<MapPanelProps>,
    next: NextGoal | null,
    here = state({ position: null, locationId: 'temple' }),
) {
    return render(
        underSpoilers(
            <MapPanel {...props({ gameState: here, getSpotHint: () => null, ...over })} />,
            scopeAt('all', { state: here, nextGoal: next }),
        ),
    );
}

const marked = (c: HTMLElement) => [
    ...c.querySelectorAll<HTMLElement>('button.map-landmark.is-next-pin'),
];

describe('MAP-463, MAP-464: the way out to Next’s place is ringed on the Map', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const pins = [
        pin('gate_n', { label: 'North gate', kind: 'exit', area: 'grounds', world: [50, 0, 80] }),
        pin('gate_s', { label: 'South gate', kind: 'exit', area: 'grounds', world: [50, 0, 5] }),
        pin('gate_w', { label: 'Mill road', kind: 'exit', area: 'mill', world: [5, 0, 50] }),
        pin('chest', { label: 'Old chest', world: [30, 0, 30] }),
    ];
    const over = { mapConfig: oneLayerMap(pins) };

    it('rings the nearest exit to the place, saying "Next: <its label>", and nothing else', () => {
        const near = state({
            locationId: 'temple',
            position: { x: 50, y: 0, z: 70, headingDeg: 0 },
        });
        const r = panel(over, goal('grounds', 'egg'), near);
        const [gate, ...rest] = marked(r.container);
        expect(rest).toHaveLength(0);
        expect(gate?.querySelector('.landmark-tag')?.textContent).toBe('Next: North gate');
        const south = state({
            locationId: 'temple',
            position: { x: 50, y: 0, z: 10, headingDeg: 0 },
        });
        const s = marked(panel(over, goal('grounds', 'egg'), south).container);
        expect(s.map(b => b.querySelector('.landmark-tag')?.textContent)).toEqual([
            'Next: South gate',
        ]);
    });

    it('marks no exit for a goal two places away, in the shown place, or nothing named', () => {
        for (const next of [goal('tower', 'egg'), goal('temple', 'chest'), null]) {
            expect(marked(panel(over, next).container)).toHaveLength(0);
        }
    });

    it('marks nothing, floor button and exit alike, when the level holds Next back', () => {
        /* what the level holds back is a goal of none (MAP-440, withNextGoal) */
        const here = state({
            position: { x: 50, y: 0, z: 70, headingDeg: 0 },
            locationId: 'temple',
        });
        expect(marked(panel(over, null, here).container)).toHaveLength(0);
        const [f1] = oneLayerMap([pin('a_1', { world: [10, 0, 10] })]).layers;
        const [f2] = oneLayerMap([pin('egg', { world: [20, 0, 20] })], 'f2').layers;
        guard(f1 && f2);
        const two = { mapConfig: { ...oneLayerMap([]), layers: [f1, f2] } };
        expect(panel(two, null).container.querySelectorAll('.is-next-floor')).toHaveLength(0);
    });

    it('says "Next" alone for an exit whose name the level does not show (MAP-463)', () => {
        const far = state({
            locationId: 'temple',
            position: { x: 50, y: 0, z: 70, headingDeg: 0 },
        });
        const r = render(
            underSpoilers(
                <MapPanel {...props({ gameState: far, getSpotHint: () => null, ...over })} />,
                scopeAt('none', { state: far, nextGoal: goal('grounds', 'egg') }),
            ),
        );
        const [gate] = marked(r.container);
        expect(gate?.querySelector('.landmark-tag')?.textContent).toBe('Next');
    });

    it('marks none with the "Mark where Next is" switch off', () => {
        const r = panel(
            { ...over, mapOptions: { ...props().mapOptions, showNextMark: false } },
            goal('grounds', 'egg'),
            state({ locationId: 'temple', position: { x: 50, y: 0, z: 70, headingDeg: 0 } }),
        );
        expect(marked(r.container)).toHaveLength(0);
    });

    it('marks the floor holding Next’s pin on a place of two floors, and none switched off', () => {
        const [f1] = oneLayerMap([pin('a_1', { world: [10, 0, 10] })]).layers;
        const [f2] = oneLayerMap([pin('egg', { world: [20, 0, 20] })], 'f2').layers;
        guard(f1 && f2);
        const two = { mapConfig: { ...oneLayerMap([]), layers: [f1, f2] } };
        const on = panel(two, goal('temple', 'egg'));
        expect(on.container.querySelectorAll('.is-next-floor')).toHaveLength(1);
        const off = panel(
            { ...two, mapOptions: { ...props().mapOptions, showNextMark: false } },
            goal('temple', 'egg'),
        );
        expect(off.container.querySelectorAll('.is-next-floor')).toHaveLength(0);
    });
});

function guard(v: unknown): asserts v {
    if (!v) throw new Error('missing layer');
}
