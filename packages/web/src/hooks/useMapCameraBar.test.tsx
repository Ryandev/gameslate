import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useMapCamera } from './useMapCamera.js';

afterEach(() => vi.unstubAllGlobals());

describe('useMapCamera', () => {
    it('MAP-542: the room under the top bar follows the bar as it takes more rows', () => {
        const watched = new Map<Element, () => void>();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(private readonly resized: () => void) {}
                observe(el: Element) {
                    watched.set(el, this.resized);
                }
                disconnect() {
                    watched.clear();
                }
            },
        );
        const stage = document.createElement('div');
        const bar = document.createElement('div');
        bar.className = 'map-bar-top';
        stage.append(bar);
        /* jsdom lays nothing out */
        let rows = 1;
        Object.defineProperty(bar, 'offsetHeight', { get: () => rows * 40 });
        const { result } = renderHook(() =>
            useMapCamera({
                stageElRef: { current: stage },
                viewportElRef: { current: null },
                vbW: 400,
                vbH: 300,
                onResetAngles: () => undefined,
            }),
        );
        expect(result.current.camera.geomRef.current.barH).toBe(40);
        rows = 2;
        watched.get(bar)?.();
        expect(result.current.camera.geomRef.current.barH).toBe(80);
    });
});
