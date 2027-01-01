import type { MapLayer } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapBaseFloors } from '../map/MapBaseFloors.js';
import { render } from '../testing/render.js';
import { FADE_MS } from './useFloorCrossfade.js';
import { updateMarker, type AnimationEnv, type LoopState } from './useMapAnimation.js';
import type { HudState } from './hudState.js';
import { useMapCamera, type MapCamera } from './useMapCamera.js';
import { useMapGestures } from './useMapGestures.js';

/*
 * MAP-583 on the real camera, its gestures and the floors: whatever leads back to the opening zoom,
 * or happens at it, the whole map is in the middle. The stage is 424×324 with no bars and the
 * drawing 400×300, so that is 12 px in from each side.
 */
const WHOLE = { zoom: 1, panX: 12, panY: 12, follow: false };

const floor = (id: string, affine: MapLayer['affine'], yRange: [number, number]): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine,
    headingOffsetDeg: 0,
    headingSign: 1,
    yRange,
    /* all in one corner of the drawing, far from its middle */
    landmarks: [{ id: 'p', label: 'p', world: [10, 0, 10] }],
});
const ground = floor('ground', [1, 0, 0, 0, 1, 0], [0, 10]);
const sameFrame = floor('same', [1, 0, 0, 0, 1, 0], [10, 20]);
const larger = floor('larger', [2, 0, -100, 0, 2, -50], [10, 20]);
const smaller = floor('smaller', [0.5, 0, 100, 0, 0.5, 75], [10, 20]);
const turned = floor('turned', [0, -1, 300, 1, 0, 0], [10, 20]);

let camera: MapCamera;
let hud: HudState;
const stage = { current: null as HTMLDivElement | null };

function Panel({ layer }: { layer: MapLayer }) {
    const made = useMapCamera({
        stageElRef: stage,
        viewportElRef: { current: null },
        vbW: 400,
        vbH: 300,
        onResetAngles: () => undefined,
    });
    camera = made.camera;
    hud = made.hudState;
    useMapGestures({
        stageElRef: stage,
        camRef: camera.camRef,
        angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
        setAngles3d: () => undefined,
        applyCameraDom: camera.applyCameraDom,
        syncHudState: camera.syncHudState,
        clampPan: camera.clampPan,
        maxZoom: camera.maxZoom,
        tookZoom: camera.tookZoom,
        gesturesEnabledRef: { current: false },
        hasMeshRef: { current: false },
        recomputeStageGeometryRef: { current: camera.recomputeStageGeometry },
        zoomAroundPointRef: { current: camera.zoomAroundPoint },
        suppressTapUntilRef: { current: 0 },
        openNoteAtClientPosRef: { current: null },
        bareTapRef: { current: null },
    });
    const base = {
        kind: 'rendered' as const,
        view: { layer, vbW: 400, vbH: 300, angles: { yawDeg: 0, pitchDeg: 90 } },
        gameId: 'g',
        assetRev: '',
        imageExt: 'webp' as const,
        tilted: false,
        renderedUrl: `/${layer.id}.webp`,
        rawSvgUrl: `${layer.id}.svg`,
        plan: null,
        cellView: () => 'shown' as const,
        onCenterYLoaded: () => undefined,
    };
    return (
        <MapBaseFloors
            layer={layer}
            place="temple"
            base={base}
            viewBox={[400, 300]}
            tilted={false}
            camera={camera}
        />
    );
}

/** The frames that ease the map to the player, at the drawing's corner, while Follow is on. */
function runFollow() {
    const env = {
        layer: ground,
        vbW: 400,
        vbH: 300,
        angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
        pivotYRef: { current: 0 },
        camRef: camera.camRef,
        geomRef: camera.geomRef,
        stageElRef: stage,
        pinElRef: { current: document.createElement('div') },
        clampPan: camera.clampPan,
        maxZoom: camera.maxZoom,
        tookZoom: camera.tookZoom,
        applyCameraDom: camera.applyCameraDom,
    } as unknown as AnimationEnv;
    const st = { smoothU: null, smoothV: null } as unknown as LoopState;
    for (let i = 0; i < 400; i++) updateMarker(env, st, { x: 10, y: 0, z: 10, headingDeg: 0 });
}

function touches(type: string, at: readonly (readonly [number, number])[]) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const list = at.map(([clientX, clientY]) => ({ target: stage.current, clientX, clientY }));
    Object.defineProperty(e, 'touches', { value: list });
    Object.defineProperty(e, 'changedTouches', { value: list });
    act(() => void stage.current?.dispatchEvent(e));
}

/** Two fingers closing, and sliding across the stage as they do. */
function pinchOut() {
    const fingers = (i: number) =>
        [
            [60 + i * 6, 100 + i],
            [360 - i * 6, 100 + i],
        ] as const;
    touches('touchstart', fingers(0));
    for (let i = 1; i <= 22; i++)
        touches(
            'touchmove',
            fingers(i).map(([x, y]) => [x + i * 3, y] as const),
        );
    touches('touchend', []);
}

const drag = () => {
    touches('touchstart', [[200, 150]]);
    touches('touchmove', [[240, 170]]);
    touches('touchend', []);
};

beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
        configurable: true,
        get: () => true,
    });
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 424 });
    Object.defineProperty(el, 'clientHeight', { value: 324 });
    document.body.append(el);
    stage.current = el;
});
afterEach(() => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    document.body.replaceChildren();
    vi.useRealTimers();
});

describe('MAP-583: the whole map is in the middle', () => {
    const show = (ui: ReturnType<typeof render>, layer: MapLayer) => {
        ui.rerender(<Panel layer={layer} />);
        act(() => void vi.advanceTimersByTime(FADE_MS * 2));
    };

    it.each<[string, (ui: ReturnType<typeof render>) => void]>([
        [
            'after a pinch out with Follow on',
            () => {
                camera.toggleFollow();
                runFollow();
                expect(camera.camRef.current.zoom).toBeGreaterThan(2);
                pinchOut();
            },
        ],
        ['after a change to a floor in the same frame', ui => show(ui, sameFrame)],
        ['after a change to a floor drawn larger', ui => show(ui, larger)],
        ['after a change to a floor drawn smaller', ui => show(ui, smaller)],
        ['after a change to a floor turned against it', ui => show(ui, turned)],
        [
            'after a change of floor that takes the zoom out to the whole map',
            ui => {
                camera.centerOnMapPointAtZoom(40, 40, 1.5);
                show(ui, larger);
            },
        ],
        [
            'after it is centred on a point at the opening zoom',
            () => camera.centerOnMapPointAtZoom(40, 40, 1),
        ],
        [
            'after a change of place',
            () => {
                camera.centerOnMapPointAtZoom(40, 40, 3);
                camera.zoomOutUnlessFollowing();
            },
        ],
        [
            'after a drag and Reset view',
            () => {
                drag();
                expect(camera.camRef.current).toMatchObject({ panX: 52, panY: 32 });
                camera.resetView();
            },
        ],
    ])('MAP-583: %s', (_what, happens) => {
        const ui = render(<Panel layer={ground} />);
        expect(camera.camRef.current).toEqual(WHOLE);
        act(() => happens(ui));
        runFollow();
        const { zoom, panX, panY, follow } = camera.camRef.current;
        expect({ zoom, follow }).toEqual({ zoom: 1, follow: false });
        expect(panX).toBeCloseTo(WHOLE.panX);
        expect(panY).toBeCloseTo(WHOLE.panY);
        ui.unmount();
    });

    it('MAP-583: dragged at the opening zoom, a change of floor leaves it there, and Reset view is offered', () => {
        const ui = render(<Panel layer={ground} />);
        expect(hud).toEqual({ zoomPct: 100, follow: false, offMiddle: false, steps: 3, step: 0 });
        drag();
        show(ui, sameFrame);
        expect(camera.camRef.current).toMatchObject({ zoom: 1, panX: 52, panY: 32 });
        expect(hud.offMiddle).toBe(true);
        act(() => camera.resetView());
        expect(hud.offMiddle).toBe(false);
        ui.unmount();
    });
});
