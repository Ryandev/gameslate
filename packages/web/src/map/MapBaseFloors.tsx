import type { MapLayer } from '@mabelguide/sdk';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { FADE_MS, useFloorCrossfade, type Outgoing } from '../hooks/useFloorCrossfade.js';
import { prefersReducedMotion } from '../hooks/prefersReducedMotion.js';
import { isWholeMap } from '../hooks/mapZoomGestures.js';
import { BaseMap, type BaseMapProps } from './MapLayers.js';
import {
    heldView,
    recentreIfOffFloor,
    toDrawing,
    type FloorTransition,
} from './floorTransition.js';

/** The part of the camera a change of floor moves (the Map's `MapCamera` is one). */
export interface FloorCamera {
    camRef: { current: { zoom: number; follow: boolean } };
    stageCenterPoint: () => { u: number; v: number };
    centerOnMapPointAtZoom: (u: number, v: number, zoom: number) => void;
    centerOnMapPoint: (u: number, v: number, minZoom: number) => void;
    isMapPointOnScreen: (u: number, v: number, margin: number) => boolean;
    /** where the player is on the floor shown, or null */
    playerPoint: () => { u: number; v: number } | null;
    /** the far end of a tapped way, to show once its floor is (MAP-315) */
    arrival: { layerId: string; x: number; z: number } | null;
}

/** The floor leaving is a picture of what was drawn: it takes no part in the new floor's 3D pivot. */
export const leavingProps = (props: BaseMapProps): BaseMapProps => ({
    ...props,
    closeUp: undefined,
    onCenterYLoaded: () => undefined,
});

const FADE_STYLE = { animationDuration: `${FADE_MS}ms` };

/** The nearest a way's arrival may be to the screen's edge before the view moves to it, in pixels. */
const EDGE_MARGIN_PX = 24;

/**
 * Whether the pictures a floor's layer holds are all drawn (MAP-437, MAP-466): its images, SVG
 * ones too, loaded or failed,
 * and a plan it waits for fetched. A floor with no picture of its own is ready at once. Read from
 * the layer's own elements, so the old floor is held for whatever kind of base map is shown.
 */
export function useLayerReady(waiting: boolean, key: string) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [readyKey, setReadyKey] = useState<string | null>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el || waiting) return undefined;
        /* an SVG <image> has no `complete`: it is drawn once it has said load or error, or, if it
         * did so before this looked, once the same address is complete as a probe picture */
        /* each <image> with the address it said load or error for: a new one is looked at afresh */
        const done = new WeakMap<Element, string | null>();
        const probes = new Map<string, HTMLImageElement>();
        const svgImageDrawn = (image: Element) => {
            const href = image.getAttribute('href');
            if (done.has(image) && done.get(image) === href) return true;
            if (!href) return true;
            let probe = probes.get(href);
            if (!probe) {
                probe = new Image();
                probe.addEventListener('load', check);
                probe.addEventListener('error', check);
                probe.src = href;
                probes.set(href, probe);
            }
            return probe.complete;
        };
        const check = () => {
            /* the stand-in beneath (MAP-564) is the same picture again: not waited for */
            const real = (sel: string) =>
                [...el.querySelectorAll(sel)].filter(e => !e.closest('.map-standin'));
            const imgs = real('img').every(img => img instanceof HTMLImageElement && img.complete);
            if (imgs && real('image').every(svgImageDrawn)) setReadyKey(key);
        };
        const said = (ev: Event) => {
            if (ev.target instanceof Element) done.set(ev.target, ev.target.getAttribute('href'));
            check();
        };
        check();
        el.addEventListener('load', said, true);
        el.addEventListener('error', said, true);
        const watch = new MutationObserver(check);
        watch.observe(el, { childList: true, subtree: true });
        return () => {
            el.removeEventListener('load', said, true);
            el.removeEventListener('error', said, true);
            watch.disconnect();
            for (const probe of probes.values()) {
                probe.removeEventListener('load', check);
                probe.removeEventListener('error', check);
            }
        };
    }, [waiting, key]);
    return { ref, ready: readyKey === key };
}

/**
 * The base map of the shown floor and, for the moment it takes to fade, of the floor just left
 * (MAP-333 to MAP-339). The new floor is drawn whole underneath, and the old one lies over it and
 * fades out, so the ground never dims. Floors of one place that stack keep the place and zoom, so a
 * staircase stays under the same spot: in one frame the camera is left alone, in another it is
 * moved and scaled and the old drawing is laid on the new one's frame. The pins and tags are the
 * viewport's own and aren't in either layer, so they show at full strength all through. Tilted, a
 * change is as it was (the tilted view is left for later).
 */
export function MapBaseFloors(props: {
    layer: MapLayer;
    /** the place the floor is of: floors of two places never fade into each other */
    place: unknown;
    base: BaseMapProps;
    viewBox: readonly [number, number];
    tilted: boolean;
    camera: FloorCamera;
}) {
    const { camera } = props;
    /* while following the player the follow decides the view */
    const holdsView = () => !camera.camRef.current.follow;
    const showsWhole = () => isWholeMap(camera.camRef.current.zoom);
    const keepPlace = (from: MapLayer, to: MapLayer, transition: FloorTransition) => {
        /* the whole map stays whole, in the middle: there is no spot to keep (MAP-583) */
        if (transition.kind !== 'marry' || !holdsView() || showsWhole()) return;
        const held = heldView(from, to, {
            ...camera.stageCenterPoint(),
            zoom: camera.camRef.current.zoom,
        });
        camera.centerOnMapPointAtZoom(held.u, held.v, held.zoom);
    };
    const showFloorIfOff = (to: MapLayer) => {
        const arrival = camera.arrival;
        camera.arrival = null;
        if (!holdsView()) return;
        if (arrival?.layerId === to.id) {
            /* MAP-315: a tapped way's far end, moved to only if it is off the screen */
            const at = toDrawing(to.affine, arrival.x, arrival.z);
            if (!camera.isMapPointOnScreen(at.u, at.v, EDGE_MARGIN_PX))
                camera.centerOnMapPoint(at.u, at.v, 0);
            return;
        }
        if (showsWhole()) return;
        /* the player's own spot is no empty stretch, however far it is from the floor's pins (MAP-633) */
        const player = camera.playerPoint();
        if (player && camera.isMapPointOnScreen(player.u, player.v, 0)) return;
        const middle = recentreIfOffFloor(to, props.viewBox, camera.stageCenterPoint());
        if (middle) camera.centerOnMapPoint(middle.u, middle.v, 0);
    };
    const { base } = props;
    /* a floor drawn from its plan has nothing to show until the plan is fetched: its own kind
     * when it is known, and `none` while the plan that decides the kind is on its way (MAP-466) */
    const waiting =
        (base.kind === 'mesh' && base.meshPending === true) ||
        (!base.plan &&
            (base.kind === 'vector' ||
                base.kind === 'rendered-cells' ||
                (base.kind === 'none' && base.planPending === true)));
    const shown = useLayerReady(waiting, props.layer.id);
    const { outgoing, fading } = useFloorCrossfade<BaseMapProps>({
        layer: props.layer,
        place: props.place,
        snapshot: props.base,
        viewBox: props.viewBox,
        enabled: !props.tilted,
        reducedMotion: prefersReducedMotion(),
        ready: shown.ready,
        onSwitch: keepPlace,
        onSettled: showFloorIfOff,
    });
    return (
        <FloorLayers
            layer={props.layer}
            outgoing={outgoing}
            fading={fading}
            layerRef={shown.ref}
            shown={<BaseMap {...props.base} />}
            leaving={o => <BaseMap {...leavingProps(o.snapshot)} />}
        />
    );
}

/**
 * The shown floor's layer, whole and never faded, and, while it changes, the one just left over it.
 * The held layer waits at full strength until `fading`, then fades out; each is keyed on its floor,
 * so a second tap mid-fade makes new elements and the fade starts again from the top (MAP-429).
 */
export function FloorLayers<S>(props: {
    layer: MapLayer;
    outgoing: Outgoing<S> | null;
    fading: boolean;
    layerRef?: Ref<HTMLDivElement>;
    shown: ReactNode;
    leaving: (o: Outgoing<S>) => ReactNode;
}) {
    const { outgoing } = props;
    return (
        <>
            <div key={props.layer.id} ref={props.layerRef} className="map-floor-layer">
                {props.shown}
            </div>
            {outgoing && (
                <div
                    key={`leaving-${outgoing.layer.id}`}
                    className={`map-floor-layer is-leaving${props.fading ? ' is-fading-out' : ''}`}
                    aria-hidden="true"
                    style={{
                        ...(props.fading ? FADE_STYLE : undefined),
                        transform: outgoing.transform ?? undefined,
                    }}
                >
                    {props.leaving(outgoing)}
                </div>
            )}
        </>
    );
}
