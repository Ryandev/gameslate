import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useMapCamera } from './useMapCamera.js';

afterEach(() => vi.unstubAllGlobals());

describe('useMapCamera', () => {
    it.each([
        { bar: 'map-bar-top', reach: 'barH' },
        { bar: 'map-bar-bottom', reach: 'footH' },
    ] as const)(
        'MAP-542, MAP-583: the room at the $bar follows it as it takes more rows',
        ({ bar: cls, reach }) => {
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
            bar.className = cls;
            stage.append(bar);
            /* jsdom lays nothing out */
            let rows = 1;
            Object.defineProperty(bar, 'offsetHeight', { get: () => rows * 40 });
            Object.defineProperty(stage, 'clientHeight', { value: 400 });
            if (cls === 'map-bar-bottom')
                Object.defineProperty(bar, 'offsetTop', { get: () => 400 - rows * 40 });
            const { result } = renderHook(() =>
                useMapCamera({
                    stageElRef: { current: stage },
                    viewportElRef: { current: null },
                    vbW: 400,
                    vbH: 300,
                    onResetAngles: () => undefined,
                }),
            );
            expect(result.current.camera.geomRef.current[reach]).toBe(40);
            rows = 2;
            watched.get(bar)?.();
            expect(result.current.camera.geomRef.current[reach]).toBe(80);
        },
    );

    it('MAP-583: a place name that comes after the Map opened is measured too', async () => {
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
        stage.innerHTML = '<div class="map-bar-top"><div class="map-floors-and-place"></div></div>';
        Object.defineProperty(stage, 'clientWidth', { value: 400 });
        const { result } = renderHook(() =>
            useMapCamera({
                stageElRef: { current: stage },
                viewportElRef: { current: null },
                vbW: 400,
                vbH: 300,
                onResetAngles: () => undefined,
            }),
        );
        const strip = () => result.current.camera.geomRef.current.clearW;
        expect(strip()).toBe(400);
        const name = document.createElement('span');
        name.className = 'map-place-caption';
        Object.defineProperty(name, 'offsetWidth', { value: 150 });
        stage.querySelector('.map-floors-and-place')?.append(name);
        await Promise.resolve();
        watched.get(name)?.();
        expect(strip()).toBe(2 * 50);
    });
});
