import { act, createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { useMapGestures } from './useMapGestures.js';
import { useMapView } from './useMapView.js';

/* MAP-547 (#829): a floor painted from an angle is always seen top-down; the gestures never turn
 * or tilt it, and a yaw carried over from another floor is reset on arrival. */

const base = oneLayerMap([]).layers[0];
if (!base) throw new Error('no layer');
const flat: MapLayer = { ...base, id: 'flat' };
const painted: MapLayer = {
    ...base,
    id: 'painted',
    camera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1],
};
const place = { ...oneLayerMap([]), layers: [flat, painted] };

type View = ReturnType<typeof useMapView>;

function mount(initial: MapLayer) {
    const out: { view?: View } = {};
    const stage = document.createElement('div');
    document.body.append(stage);
    const stageRef = { current: stage };
    const viewport = createRef<HTMLDivElement>();
    function Probe(q: { active: MapLayer }) {
        const v = useMapView({
            mapConfig: place,
            placeViewBox: place.viewBox,
            mapOptions: { ...props().mapOptions, enable3dGestures: true },
            playerHere: true,
            positionRef: { current: null },
            gameId: null,
            registryBaseUrl: '',
            activeLayer: q.active,
            setManualLayerId: () => undefined,
            localAssetsRev: '',
            localImageExt: 'webp',
            stageElRef: stageRef,
            viewportElRef: viewport,
        });
        out.view = v;
        useMapGestures({
            stageElRef: stageRef,
            camRef: v.camera.camRef,
            applyCameraDom: v.camera.applyCameraDom,
            syncHudState: v.camera.syncHudState,
            clampPan: v.camera.clampPan,
            tookZoom: v.camera.tookZoom,
            tookDrag: v.camera.tookDrag,
            angles3dRef: v.angles3dRef,
            setAngles3d: v.setAngles3d,
            gesturesEnabledRef: v.gesturesEnabledRef,
            hasMeshRef: v.hasMeshRef,
            recomputeStageGeometryRef: v.recomputeStageGeometryRef,
            zoomAroundPointRef: v.zoomAroundPointRef,
            suppressTapUntilRef: { current: 0 },
            openNoteAtClientPosRef: { current: null },
            bareTapRef: { current: null },
        });
        return null;
    }
    const r = render(<Probe active={initial} />);
    const view = () => {
        if (!out.view) throw new Error('not rendered');
        return out.view;
    };
    return { stage, view, show: (l: MapLayer) => r.rerender(<Probe active={l} />) };
}

function touches(stage: HTMLElement, type: 'touchstart' | 'touchmove', pts: [number, number][]) {
    const list = pts.map(([x, y], i) => ({ identifier: i, target: stage, clientX: x, clientY: y }));
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: list });
    Object.defineProperty(e, 'changedTouches', { value: list });
    stage.dispatchEvent(e);
}

/* two fingers 100 px apart, turned a quarter turn about their midpoint, the spread unchanged */
const twist = (stage: HTMLElement) => {
    touches(stage, 'touchstart', [
        [100, 150],
        [200, 150],
    ]);
    touches(stage, 'touchmove', [
        [150, 100],
        [150, 200],
    ]);
};

const orbit = (stage: HTMLElement) => {
    stage.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 60, clientY: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
};

describe('MAP-547: a camera floor is never turned or tilted by a gesture', () => {
    afterEach(() => document.body.replaceChildren());

    it('MAP-547: a two-finger twist turns a floor without a camera, as before', () => {
        const m = mount(flat);
        act(() => twist(m.stage));
        expect(m.view().angles3d.yawDeg).not.toBe(0);
    });

    it('MAP-547: a two-finger twist leaves a camera floor unturned', () => {
        const m = mount(painted);
        act(() => twist(m.stage));
        expect(m.view().angles3d.yawDeg).toBe(0);
        expect(m.view().isTiltedOrRotated).toBe(false);
    });

    it('MAP-547: a shift-drag turns a floor without a camera, and leaves a camera floor', () => {
        const f = mount(flat);
        act(() => orbit(f.stage));
        expect(f.view().angles3d.yawDeg).not.toBe(0);
        const p = mount(painted);
        act(() => orbit(p.stage));
        expect(p.view().angles3d.yawDeg).toBe(0);
    });

    it('MAP-547: arriving on a camera floor resets a yaw carried over from another floor', () => {
        const m = mount(flat);
        act(() => twist(m.stage));
        expect(m.view().angles3d.yawDeg).not.toBe(0);
        m.show(painted);
        expect(m.view().angles3d.yawDeg).toBe(0);
        expect(m.view().angles3dRef.current.yawDeg).toBe(0);
    });
});
