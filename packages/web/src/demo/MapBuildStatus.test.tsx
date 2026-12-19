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

    it('DEMO-21: a failed build says why and does not look like a map still building', () => {
        const { host, root } = show('the map took longer than 180 s and was stopped');
        expect(host.textContent).toContain('could not be built');
        expect(host.textContent).toContain('longer than 180 s');
        expect(host.textContent).not.toContain('Building the map');
        act(() => root.unmount());
    });
});
