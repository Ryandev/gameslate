import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { engineBridge } from './engineBridge.js';
import { loadSteps } from './loadSteps.js';
import { BUILDING, BUILDING_LONG, MapBuildStatus, USUAL_BUILD_MS } from './MapBuildStatus.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeEach(() => {
    loadSteps.reset();
    loadSteps.set('map', 'working');
});
afterEach(() => {
    vi.useRealTimers();
    loadSteps.reset();
    engineBridge.setStatus({ state: 'recorded' });
});

function show(error: string | null) {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<MapBuildStatus error={error} />));
    return { host, root };
}

const bar = (host: HTMLElement) => host.querySelector<HTMLElement>('[role=progressbar]');
const stepState = (host: HTMLElement, id: string) =>
    host.querySelector(`[data-step=${id}]`)?.getAttribute('data-state');

describe('the map-building state', () => {
    it('DEMO-21: while the map builds the page says so, and no second-by-second counter is announced', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        expect(host.textContent).toContain('Building the map');
        const live = host.querySelectorAll('[role=status]');
        expect(live).toHaveLength(1);
        const said = live[0]?.textContent;
        act(() => {
            vi.advanceTimersByTime(3000);
        });
        /* the live region's text is the same after three seconds: nothing ticks in it */
        expect(host.querySelector('[role=status]')?.textContent).toBe(said);
        expect(host.textContent).not.toMatch(/\d+ s\b/);
        act(() => root.unmount());
    });

    it('DEMO-29: while it builds the outline is inert and hidden, the region is busy, with the warning and the loading bar', () => {
        const { host, root } = show(null);
        const outline = host.querySelector('[data-testid=app-outline]');
        expect(outline?.hasAttribute('inert')).toBe(true);
        expect(outline?.getAttribute('aria-hidden')).toBe('true');
        expect(host.querySelector('[data-testid=map-build]')?.getAttribute('aria-busy')).toBe(
            'true',
        );
        expect(host.querySelector('[role=status]')?.textContent).toBe(BUILDING);
        expect(bar(host)).not.toBeNull();
        act(() => root.unmount());
    });

    it('DEMO-29: past the usual minute the one live message is swapped for "may take longer", once', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        act(() => {
            vi.advanceTimersByTime(USUAL_BUILD_MS - 1);
        });
        expect(host.querySelector('[role=status]')?.textContent).toBe(BUILDING);
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(host.querySelector('[role=status]')?.textContent).toBe(BUILDING_LONG);
        expect(host.querySelectorAll('[role=status]')).toHaveLength(1);
        expect(host.textContent).not.toContain('Building the map in your browser');
        act(() => root.unmount());
    });

    it('DEMO-32: the bar counts the steps really through (engine, map, first reading), each step says its state, and the bar is gone when all are', () => {
        const { host, root } = show(null);
        const value = () => bar(host)?.getAttribute('aria-valuenow');
        const fill = () => bar(host)?.querySelector<HTMLElement>('div')?.style.width;
        expect(bar(host)?.getAttribute('aria-valuemax')).toBe('3');
        expect([value(), fill()]).toEqual(['0', '0%']);
        expect(stepState(host, 'engine')).toBe('working');
        expect(stepState(host, 'map')).toBe('working');
        expect(stepState(host, 'live')).toBe('waiting');
        /* the map's sentence first; with the map through, the engine's */
        act(() => loadSteps.set('map', 'done'));
        expect(host.querySelector('[role=status]')?.textContent).toBe(
            'Starting the game engine in your browser…',
        );
        act(() => loadSteps.set('map', 'working'));
        act(() => loadSteps.set('engine', 'done'));
        expect([value(), fill()]).toEqual(['1', '33%']);
        expect(bar(host)?.getAttribute('aria-valuetext')).toBe('1 of 3 steps done');
        act(() => {
            loadSteps.set('map', 'done');
            loadSteps.set('live', 'working');
        });
        expect(value()).toBe('2');
        expect(host.querySelector('[role=status]')?.textContent).toBe(
            'Connecting the app to the game…',
        );
        /* the live line has started but has read nothing yet: still connecting */
        act(() => engineBridge.setStatus({ state: 'running', readings: 0 }));
        expect(value()).toBe('2');
        act(() => engineBridge.setStatus({ state: 'running', readings: 1 }));
        expect(host.querySelector('[data-testid=demo-loading]')).toBeNull();
        expect(bar(host)).toBeNull();
        act(() => root.unmount());
    });

    it.each([
        ['no engine in the build', 'skipped', 'not in this build', 'skipped'],
        ['an engine that failed', 'failed', 'failed', 'skipped'],
    ] as const)(
        'DEMO-32: with %s the live step does not wait for a reading that cannot come',
        (_name, engine, word, live) => {
            const { host, root } = show(null);
            act(() => {
                loadSteps.set('engine', engine);
                loadSteps.set('live', 'working');
            });
            expect(host.querySelector('[data-step=engine] .demo-step-state')?.textContent).toBe(
                word,
            );
            expect(stepState(host, 'live')).toBe(live);
            act(() => root.unmount());
        },
    );

    it('DEMO-32: each step says its state once, on the right: the Missions tick when done, a word only when skipped or failed', () => {
        const { host, root } = show(null);
        act(() => {
            loadSteps.set('engine', 'done');
            loadSteps.set('live', 'working');
        });
        const row = (id: string) => host.querySelector(`[data-step=${id}]`);
        expect(row('engine')?.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('Done');
        expect(row('engine')?.querySelector('.guide-mark.is-done')?.textContent).toBe('✓');
        expect(row('engine')?.querySelector('.demo-step-state')).toBeNull();
        /* in progress and waiting are the row's ink, said to a reader only */
        expect(row('map')?.querySelector('.demo-step-state.visually-hidden')?.textContent).toBe(
            'in progress',
        );
        expect(row('live')?.querySelector('[role=img]')).toBeNull();
        act(() => loadSteps.set('live', 'failed'));
        const failed = row('live')?.querySelector('.demo-step-state');
        expect(failed?.textContent).toBe('failed');
        expect(failed?.classList.contains('visually-hidden')).toBe(false);
        /* one mark per row: no dot on the left as well */
        expect(host.querySelector('.demo-step-mark')).toBeNull();
        act(() => root.unmount());
    });

    it('DEMO-32: a live reading that stopped settles the step as failed', () => {
        const { host, root } = show(null);
        act(() => {
            loadSteps.set('live', 'working');
            engineBridge.setStatus({ state: 'failed', message: 'x' });
        });
        expect(stepState(host, 'live')).toBe('failed');
        act(() => root.unmount());
    });

    it('DEMO-21: a failed build says why, as an alert, with no outline and no bar', () => {
        const { host, root } = show('the map took longer than 180 s and was stopped');
        expect(host.querySelector('[role=alert]')?.textContent).toContain('could not be built');
        expect(host.textContent).toContain('longer than 180 s');
        expect(host.textContent).not.toContain('Building the map');
        expect(bar(host)).toBeNull();
        expect(host.querySelector('[data-testid=app-outline]')).toBeNull();
        expect(host.querySelector('[aria-busy]')).toBeNull();
        act(() => root.unmount());
    });
});
