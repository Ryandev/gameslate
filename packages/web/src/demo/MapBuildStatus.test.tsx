import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapBuildStatus } from './MapBuildStatus.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
afterEach(() => vi.useRealTimers());

function show(error: string | null) {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<MapBuildStatus error={error} />));
    return { host, root };
}

const tick = (s: number) =>
    act(() => {
        vi.advanceTimersByTime(s * 1000);
    });
const bar = (host: HTMLElement) => host.querySelector<HTMLElement>('[role=progressbar]');
const percent = (host: HTMLElement) => Number(bar(host)?.getAttribute('data-progress'));

describe('the map-building state', () => {
    it('DEMO-21: while the map builds the page says so, and no second-by-second counter is announced', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        expect(host.textContent).toContain('Building the map');
        const live = host.querySelectorAll('[role=status]');
        expect(live).toHaveLength(1);
        const said = live[0]?.textContent;
        tick(3);
        /* the live region's text is the same after three seconds: nothing ticks in it */
        expect(host.querySelector('[role=status]')?.textContent).toBe(said);
        expect(host.textContent).not.toMatch(/\d+ s\b/);
        act(() => root.unmount());
    });

    it('DEMO-29: while it builds the outline is inert and hidden, the region is busy, there is a warning and a bar that is not full', () => {
        const { host, root } = show(null);
        const outline = host.querySelector('[data-testid=app-outline]');
        expect(outline?.hasAttribute('inert')).toBe(true);
        expect(outline?.getAttribute('aria-hidden')).toBe('true');
        expect(host.querySelector('[data-testid=map-build]')?.getAttribute('aria-busy')).toBe(
            'true',
        );
        expect(host.querySelector('[role=status]')?.textContent).toContain(
            'Building the map in your browser: this can take up to a minute, longer on a phone',
        );
        expect(percent(host)).toBeLessThan(100);
        /* an estimate is not read out as a number */
        expect(bar(host)?.hasAttribute('aria-valuenow')).toBe(false);
        act(() => root.unmount());
    });

    it('DEMO-29: the bar moves, its fill is its percentage, it never reaches 100, and past the usual minute the warning itself says it may take longer', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        tick(10);
        const early = percent(host);
        expect(early).toBeGreaterThan(0);
        expect(bar(host)?.querySelector<HTMLElement>('div')?.style.width).toBe(`${early}%`);
        expect(host.textContent).not.toContain('may take longer');
        tick(600);
        expect(percent(host)).toBeGreaterThan(early);
        expect(percent(host)).toBeLessThan(100);
        expect(bar(host)?.querySelector<HTMLElement>('div')?.style.width).toBe(`${percent(host)}%`);
        /* swapped in the one live message, not added under it */
        expect(host.querySelector('[role=status]')?.textContent).toContain('may take longer');
        expect(host.textContent).not.toContain('Building the map in your browser');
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
