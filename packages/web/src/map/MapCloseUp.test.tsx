// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { BaseMap, type BaseMapProps } from './MapLayers.js';
import type { CloseUpFeed } from './useCloseUp.js';

const closeUp = {
    from: 2,
    cells: {
        mid: { box: [350, 200, 100, 100], images: [{ id: 'mid-100', width: 100, height: 100 }] },
        held: { box: [360, 210, 80, 80], images: [{ id: 'held-100', width: 80, height: 80 }] },
    },
} as never;
const layer = { id: 'f1', name: 'Hall', closeUp } as never;
const view = { layer, vbW: 1000, vbH: 500, angles: { yawDeg: 0, pitchDeg: 90 } };
const rect = (cell: string, x: number) => ({
    kind: 'rect',
    cell,
    attrs: { x: String(x), y: '200', width: '100', height: '100' },
    paint: { fill: 'red' },
});
const stroke = {
    kind: 'line',
    cell: 'mid',
    attrs: { x1: '350', y1: '200', x2: '450', y2: '200' },
    paint: { stroke: '#7dd3fc' },
};
const plan = { cellAreas: [], shapes: [rect('mid', 350), rect('held', 360), stroke] } as never;

const screen = { zoom: 3, view: { x: 300, y: 150, width: 200, height: 200 } };
const listeners = new Set<() => void>();
const camera: CloseUpFeed['camera'] = {
    onFrame: l => {
        listeners.add(l);
        return () => void listeners.delete(l);
    },
    screenView: () => ({ ...screen, cssPixelsPerUnit: 1 }),
};
const feedOf = (over: Partial<CloseUpFeed> = {}): CloseUpFeed => ({
    camera,
    floorKey: 'f1',
    closeUp,
    cellView: cell => (cell === 'held' ? 'masked' : 'shown'),
    mode: 'render',
    tilted: false,
    built: new Set(['mid-100', 'held-100']),
    urlOf: id => `/local-assets/g/maps/${id}.webp`,
    ...over,
});
const baseOf = (over: Partial<BaseMapProps> = {}): BaseMapProps => ({
    kind: 'rendered-cells',
    view,
    gameId: 'g',
    assetRev: '',
    imageExt: 'webp',
    tilted: false,
    renderedUrl: '/local-assets/g/maps/f1.webp',
    rawSvgUrl: 'maps/f1.svg',
    plan,
    cellView: cell => (cell === 'held' ? 'masked' : 'shown'),
    onCenterYLoaded: () => undefined,
    closeUp: feedOf(),
    ...over,
});

/* every picture the page makes through `new Image()`: what it was told to load, and when it decodes */
const made: HTMLImageElement[] = [];
const decodes: Array<() => void> = [];
const reduceMotion = (on: boolean) =>
    vi.stubGlobal('matchMedia', () => ({ matches: on, addEventListener: () => undefined }));
const later = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 300)));
const clipCells = (root: Element) =>
    [...root.querySelectorAll('.map-ground > svg clipPath [data-cell]')].map(el =>
        el.getAttribute('data-cell'),
    );

beforeEach(() => {
    made.length = 0;
    decodes.length = 0;
    screen.zoom = 3;
    reduceMotion(true);
    class FakeImage {
        constructor() {
            const img = document.createElement('img');
            Object.defineProperty(img, 'decode', {
                value: () => new Promise<void>(ok => decodes.push(ok)),
            });
            made.push(img);
            return img;
        }
    }
    vi.stubGlobal('Image', FakeImage);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('MAP-614: the Map draws the close picture, and the flat one goes once it is there', () => {
    it('MAP-614: the flat drawing of a room stays while its picture decodes, then is cut away', async () => {
        const { container } = render(<BaseMap {...baseOf()} />);
        expect(made.map(i => i.getAttribute('src'))).toEqual(['/local-assets/g/maps/mid-100.webp']);
        expect(container.querySelector('.map-closeup')).toBeNull();
        expect(clipCells(container)).toEqual(['mid']);
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        const picture = container.querySelector(
            '.map-ground > .map-closeup [data-close-cell="mid"]',
        );
        expect(picture?.querySelector('img')).toBe(made[0]);
        expect(clipCells(container)).toEqual([]);
    });

    it('MAP-614: with a fade the flat drawing is cut only after about 150 ms', async () => {
        reduceMotion(false);
        const { container } = render(<BaseMap {...baseOf()} />);
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        expect(container.querySelector('.map-closeup img')).not.toBeNull();
        expect(clipCells(container)).toEqual(['mid']);
        await act(() => new Promise<void>(resolve => setTimeout(resolve, 200)));
        expect(clipCells(container)).toEqual([]);
    });
});

describe('MAP-615: no request names a room that is held back', () => {
    it('MAP-615: only the shown room is asked for', () => {
        render(<BaseMap {...baseOf()} />);
        expect(made.map(i => i.getAttribute('src'))).toEqual(['/local-assets/g/maps/mid-100.webp']);
    });

    it('MAP-615: an id the build has not listed is not asked for', () => {
        render(<BaseMap {...baseOf({ closeUp: feedOf({ built: new Set() }) })} />);
        expect(made).toEqual([]);
    });
});

describe('MAP-616: what is dropped is out of the page', () => {
    it('MAP-616: a zoom back out drops the picture and clears its src', async () => {
        const { container } = render(<BaseMap {...baseOf()} />);
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        screen.zoom = 1.5;
        act(() => listeners.forEach(l => l()));
        await later();
        expect(container.querySelector('.map-closeup')).toBeNull();
        expect(made[0]?.hasAttribute('src')).toBe(false);
        expect(clipCells(container)).toEqual(['mid']);
    });

    it('MAP-616: leaving the Map clears every picture and leaves no timer or listener', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        reduceMotion(false);
        const { unmount } = render(<BaseMap {...baseOf()} />);
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        unmount();
        expect(made[0]?.hasAttribute('src')).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
        expect(listeners.size).toBe(0);
    });
});

describe('MAP-618: Outline and a tilted map draw none', () => {
    it.each([
        ['outline', { mode: 'outline' as const, tilted: false }],
        ['a tilted map', { mode: 'render' as const, tilted: true }],
    ])('MAP-618: %s asks for nothing and draws the flat picture', (_name, over) => {
        const { container } = render(<BaseMap {...baseOf({ closeUp: feedOf(over) })} />);
        expect(made).toEqual([]);
        expect(container.querySelector('.map-closeup')).toBeNull();
    });

    it('MAP-618: in Hybrid the pictures come before the lines, which lie over the ground', async () => {
        const { container } = render(
            <BaseMap {...baseOf({ closeUp: feedOf({ mode: 'hybrid' }), hybridLines: true })} />,
        );
        await act(async () => {
            decodes.forEach(ok => ok());
            await Promise.resolve();
        });
        const ground = container.querySelector('.map-ground');
        const lines = container.querySelector('.map-hybrid-lines');
        expect(ground?.querySelector('.map-closeup')).not.toBeNull();
        expect(lines).not.toBeNull();
        expect(ground?.contains(lines ?? null)).toBe(false);
        expect(ground?.compareDocumentPosition(lines ?? ground ?? container)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });
});

describe('MAP-619: a layer without close pictures is drawn as before', () => {
    it('MAP-619: the page is the same with no feed as with a feed of a layer without `closeUp`', () => {
        const plain = render(<BaseMap {...baseOf({ closeUp: undefined })} />).container.innerHTML;
        const noField = render(<BaseMap {...baseOf({ closeUp: feedOf({ closeUp: undefined }) })} />)
            .container.innerHTML;
        expect(noField.replace(/map-cells-[^"')]+/g, 'id')).toBe(
            plain.replace(/map-cells-[^"')]+/g, 'id'),
        );
        expect(plain).not.toContain('map-closeup');
        expect(made).toEqual([]);
    });

    it('MAP-619: zoomed in with nothing decoded yet the page is the same as before', () => {
        const before = render(<BaseMap {...baseOf({ closeUp: undefined })} />).container.innerHTML;
        const zoomed = render(<BaseMap {...baseOf()} />).container.innerHTML;
        expect(zoomed.replace(/map-cells-[^"')]+/g, 'id')).toBe(
            before.replace(/map-cells-[^"')]+/g, 'id'),
        );
    });
});

describe('MAP-614: a room that settles on a bigger picture is never left with neither', () => {
    it('MAP-614: the large picture takes over a covering small one with the flat drawing still cut and no new fade', async () => {
        reduceMotion(false);
        const sizes = {
            from: 2,
            cells: {
                mid: {
                    box: [350, 200, 100, 100],
                    images: [
                        { id: 'mid-100', width: 100, height: 100 },
                        { id: 'mid-200', width: 200, height: 200 },
                    ],
                },
            },
        } as never;
        const scale = { ppu: 0.5 };
        const swapCamera: CloseUpFeed['camera'] = {
            onFrame: camera.onFrame,
            screenView: () => ({ ...screen, cssPixelsPerUnit: scale.ppu }),
        };
        const feed = feedOf({
            camera: swapCamera,
            closeUp: sizes,
            built: new Set(['mid-100', 'mid-200']),
        });
        const { container } = render(
            <BaseMap
                {...baseOf({
                    closeUp: feed,
                    view: { ...view, layer: { id: 'f1', name: 'Hall', closeUp: sizes } as never },
                })}
            />,
        );
        await act(async () => {
            decodes[0]?.();
            await Promise.resolve();
        });
        await later();
        expect(clipCells(container)).toEqual([]);
        scale.ppu = 2;
        act(() => listeners.forEach(l => l()));
        await later();
        expect(made).toHaveLength(2);
        await act(async () => {
            decodes[1]?.();
            await Promise.resolve();
        });
        expect(clipCells(container)).toEqual([]);
        const shown = container.querySelectorAll('.map-closeup [data-close-cell="mid"] img');
        expect([...shown]).toEqual([made[1]]);
        expect(made[1]?.classList.contains('is-swap')).toBe(true);
    });
});
