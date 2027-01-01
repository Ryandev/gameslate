import { act, createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { useMapView } from './useMapView.js';

/* MAP-500 (#794): centring on a pin of another floor, from a floor with a canvas of its own, is in
 * the other floor's units, once it shows. */

const base = oneLayerMap([]).layers[0];
if (!base) throw new Error('no layer');
const own: MapLayer = { ...base, id: 'f1' };
const wide: MapLayer = { ...base, id: 'whole', viewBox: [200, 100] };
const place = { ...oneLayerMap([]), viewBox: [100, 100] as [number, number], layers: [own, wide] };

describe('MAP-500: centring across canvases', () => {
    it("centres in the target floor's canvas once it shows, not the floor left", () => {
        const centred = vi.fn();
        const out: { current?: ReturnType<typeof useMapView> } = {};
        const stage = createRef<HTMLDivElement>();
        const viewport = createRef<HTMLDivElement>();
        const shown = (active: MapLayer, vb: [number, number]) => {
            const p = props();
            return (
                <Probe
                    active={active}
                    mapConfig={{ ...place, viewBox: vb }}
                    mapOptions={p.mapOptions}
                />
            );
        };
        function Probe(q: {
            active: MapLayer;
            mapConfig: typeof place;
            mapOptions: ReturnType<typeof props>['mapOptions'];
        }) {
            const v = useMapView({
                mapConfig: q.mapConfig,
                placeViewBox: [100, 100],
                mapOptions: q.mapOptions,
                playerHere: true,
                positionRef: { current: null },
                gameId: null,
                registryBaseUrl: '',
                activeLayer: q.active,
                setManualLayerId: () => undefined,
                localAssetsRev: '',
                localImageExt: 'webp',
                stageElRef: stage,
                viewportElRef: viewport,
            });
            v.camera.centerOnMapPoint = centred;
            out.current = v;
            return null;
        }
        const r = render(shown(wide, [200, 100]));
        const pinOnOwn = { layer: own, world: [50, 0, 50] as [number, number, number] };
        act(() => out.current?.centerCameraOnWorld(pinOnOwn, 2));
        /* not yet: the floor is still the wide one */
        expect(centred).not.toHaveBeenCalled();
        r.rerender(shown(own, [100, 100]));
        expect(centred).toHaveBeenCalledTimes(1);
        expect(centred).toHaveBeenCalledWith(50, 50, 2);
    });
});
