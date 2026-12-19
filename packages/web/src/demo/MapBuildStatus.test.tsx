import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { MapBuildStatus } from './MapBuildStatus.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function show(error: string | null) {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<MapBuildStatus error={error} />));
    return { host, root };
}

describe('the map-building state', () => {
    it('DEMO-21: while the map builds the page says so, counting seconds', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        expect(host.textContent).toContain('Building the map');
        act(() => {
            vi.advanceTimersByTime(3000);
        });
        expect(host.textContent).toContain('3 s');
        act(() => root.unmount());
        vi.useRealTimers();
    });

    it('DEMO-29: while it builds the app outline is inert and busy, there is a warning and a bar that is not full', () => {
        const { host, root } = show(null);
        const outline = host.querySelector('[data-testid=app-outline]');
        expect(outline?.hasAttribute('inert')).toBe(true);
        expect(outline?.getAttribute('aria-busy')).toBe('true');
        expect(host.textContent).toContain(
            'Building the map in your browser: this can take up to a minute, longer on a phone',
        );
        const bar = host.querySelector('[role=progressbar]');
        expect(Number(bar?.getAttribute('aria-valuenow'))).toBeLessThan(100);
        act(() => root.unmount());
    });

    it('DEMO-29: the bar moves, never reaches 100, and past the usual minute says it may take longer', () => {
        vi.useFakeTimers();
        const { host, root } = show(null);
        const now = () =>
            Number(host.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'));
        act(() => {
            vi.advanceTimersByTime(10_000);
        });
        const early = now();
        expect(early).toBeGreaterThan(0);
        expect(host.textContent).not.toContain('may take longer');
        act(() => {
            vi.advanceTimersByTime(600_000);
        });
        expect(now()).toBeGreaterThan(early);
        expect(now()).toBeLessThan(100);
        expect(host.textContent).toContain('This may take longer');
        act(() => root.unmount());
        vi.useRealTimers();
    });

    it('DEMO-21: a failed build says why and does not look like a map still building', () => {
        const { host, root } = show('the map took longer than 180 s and was stopped');
        expect(host.textContent).toContain('could not be built');
        expect(host.textContent).toContain('longer than 180 s');
        expect(host.textContent).not.toContain('Building the map');
        /* DEMO-29: the bar is gone and the app stays out of reach, with the reason */
        expect(host.querySelector('[role=progressbar]')).toBeNull();
        expect(host.querySelector('[data-testid=app-outline]')?.hasAttribute('inert')).toBe(true);
        act(() => root.unmount());
    });
});
