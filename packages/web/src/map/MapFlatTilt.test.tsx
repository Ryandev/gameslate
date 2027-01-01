import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { PAPER, sheetMesh } from '../testing/sheetMesh.js';
import { meshBuffers, type ParsedMeshData } from './mesh-gl.js';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';

/* MAP-647 through the real Map: two paper floors (Super Metroid's are), and two with real height. */

const h = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('./mesh-gl.js', async importOriginal => ({
    ...(await importOriginal<object>()),
    loadMeshAndAtlas: h.load,
}));

const HIGH_UP = 100;
const meshOf = (raisedBy: number): ParsedMeshData => ({
    ...meshBuffers(
        sheetMesh(PAPER.map((piece, i) => ({ ...piece, y: (piece.y ?? 0) + i * raisedBy }))),
    ),
    atlasBitmap: { src: 's.webp', naturalWidth: 200, naturalHeight: 170 } as HTMLImageElement,
});

const FLOORS = ['paper', 'paper-2', 'tower', 'tower-2'];
const layerOf = (id: string): MapLayer => {
    const [layer] = oneLayerMap([], id).layers;
    if (!layer) throw new Error('no layer');
    return layer;
};
const placeOf = (floor: string): Partial<MapPanelProps> => ({
    locationId: floor,
    mapConfig: { ...oneLayerMap([]), layers: [layerOf(floor)] },
});

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 20)));

/* a turn by hand is drawn in the page's next frame (MAP-648) */
const nextFrame = () => act(() => new Promise<void>(done => requestAnimationFrame(() => done())));

/** A shift-drag on the Map, which turns it by `right` and tilts it by `up`. */
const shiftDrag = (root: HTMLElement, { right = 0, up = 0 }) => {
    act(() => {
        const at = (x: number, y: number) => ({ clientX: x, clientY: y, bubbles: true });
        root.querySelector('.map-stage')?.dispatchEvent(
            new MouseEvent('mousedown', { ...at(200, 200), button: 0, shiftKey: true }),
        );
        window.dispatchEvent(new MouseEvent('mousemove', at(200 + right, 200 - up)));
        window.dispatchEvent(new MouseEvent('mouseup'));
    });
    return nextFrame();
};

/** Two fingers, side by side, drawn up the Map together. */
const twoFingersUp = (root: HTMLElement) => {
    act(() => {
        const touch = (type: string, y: number) => {
            const touches = [150, 250].map(x => ({ clientX: x, clientY: y }));
            const event = new Event(type, { bubbles: true, cancelable: true });
            root.querySelector('.map-stage')?.dispatchEvent(
                Object.assign(event, { touches, changedTouches: touches }),
            );
        };
        touch('touchstart', 300);
        for (const y of [280, 260, 240, 220]) touch('touchmove', y);
    });
    return nextFrame();
};

describe('MAP-647: a flat map has no Tilt', () => {
    /* each floor's mesh, given when the test lets it through */
    let held: Map<string, () => void>;
    beforeEach(() => {
        held = new Map();
        h.load.mockReset();
        h.load.mockImplementation(
            (_gameId: string, layerId: string) =>
                new Promise(resolve =>
                    held.set(layerId, () =>
                        resolve(meshOf(layerId.startsWith('tower') ? HIGH_UP : 0)),
                    ),
                ),
        );
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    async function open(floor: string, over: Partial<MapPanelProps> = {}) {
        const panel = (at: string) => (
            <MapPanel
                {...mapPanelProps({ ...placeOf(at), localMeshes: new Set(FLOORS), ...over })}
            />
        );
        const screen = render(panel(floor));
        await settle();
        const buttons = () =>
            [...screen.container.querySelectorAll('.panel-tools button')].map(b => b.textContent);
        return {
            root: screen.container,
            buttons,
            tilts: () => buttons().some(text => text === 'Tilt' || /^\d+°$/.test(text ?? '')),
            press: (name: string) => screen.click(screen.button(name)),
            go: async (to: string) => {
                screen.rerender(panel(to));
                await settle();
            },
            read: async (at: string) => {
                held.get(at)?.();
                await settle();
            },
        };
    }

    it('offers none, before its mesh is read and after', async () => {
        const map = await open('paper');
        expect(map.tilts()).toBe(false);
        await map.read('paper');
        expect(map.root.querySelector('.map-flat-sheet')).not.toBeNull();
        expect(map.tilts()).toBe(false);
    });

    it('offers none in Outline either, where its picture is not shown', async () => {
        const mapOptions = { ...mapPanelProps().mapOptions, mapMode: 'outline' as const };
        const map = await open('paper', { mapOptions });
        await map.read('paper');
        expect(map.tilts()).toBe(false);
    });

    it('is not tilted by two fingers or the mouse, and turns, with North to put it back', async () => {
        const map = await open('paper');
        await map.read('paper');
        await twoFingersUp(map.root);
        await shiftDrag(map.root, { up: -60 });
        await shiftDrag(map.root, { up: 60 });
        expect(map.buttons()).not.toContain('North');
        await shiftDrag(map.root, { right: 60 });
        expect(map.buttons()).toContain('North');
        map.press('North');
        expect(map.buttons()).not.toContain('North');
    });

    it('a floor with height offers Tilt once it is read, and tilts by hand', async () => {
        const map = await open('tower');
        await map.read('tower');
        expect(map.buttons()).toContain('Tilt');
        await shiftDrag(map.root, { up: 60 });
        expect(map.buttons()).toContain('69°');
    });

    it('a floor with a painted picture offers Tilt at once, its mesh unread', async () => {
        const map = await open('tower', { localMapLayers: new Set(['tower']) });
        expect(map.buttons()).toContain('Tilt');
        expect(h.load).not.toHaveBeenCalled();
    });

    it('the button stays as it was from floor to floor while the next mesh is read', async () => {
        const map = await open('tower');
        await map.read('tower');
        await map.go('tower-2');
        expect(map.tilts()).toBe(true);
        await map.read('tower-2');
        expect(map.tilts()).toBe(true);
        await map.go('paper');
        await map.read('paper');
        expect(map.tilts()).toBe(false);
        await map.go('paper-2');
        expect(map.tilts()).toBe(false);
    });

    it('a tilt made before the mesh is read ends when the floor proves flat', async () => {
        const map = await open('tower');
        await map.read('tower');
        await map.go('paper');
        await shiftDrag(map.root, { up: 60 });
        expect(map.buttons()).toContain('69°');
        await map.read('paper');
        expect(map.tilts()).toBe(false);
        /* a view still tilted would have North */
        expect(map.buttons()).not.toContain('North');
    });
});
