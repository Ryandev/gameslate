import type { MapLayer } from '@gameslate/sdk';
import type { ReactNode } from 'react';
import { FADE_MS, useFloorCrossfade, type Outgoing } from '../hooks/useFloorCrossfade.js';
import { prefersReducedMotion } from '../hooks/prefersReducedMotion.js';
import { BaseMap, type BaseMapProps } from './MapLayers.js';
import { heldView, recentreIfOffFloor, type FloorTransition } from './floorTransition.js';

/** The part of the camera a change of floor moves (the Map's `MapCamera` is one). */
export interface FloorCamera {
    camRef: { current: { zoom: number; follow: boolean } };
    stageCenterPoint: () => { u: number; v: number };
    centerOnMapPointAtZoom: (u: number, v: number, zoom: number) => void;
    centerOnMapPoint: (u: number, v: number, minZoom: number) => void;
}

/** The floor leaving is a picture of what was drawn: it takes no part in the new floor's 3D pivot. */
export const leavingProps = (props: BaseMapProps): BaseMapProps => ({
    ...props,
    onCenterYLoaded: () => undefined,
});

const FADE_STYLE = { animationDuration: `${FADE_MS}ms` };

/**
 * The base map of the shown floor and, for the moment it takes to fade, of the floor just left
 * (MAP-333 to MAP-339). Floors that overlap keep the place and zoom, so a staircase stays under
 * the same spot: in one frame the camera is left alone, in another it is moved and scaled and the
 * old drawing is laid on the new one's frame. The pins and tags are the viewport's own and aren't
 * in either layer, so they show at full strength all through. Tilted, a change is as it was
 * (the tilted view is left for later).
 */
export function MapBaseFloors(props: {
    layer: MapLayer;
    base: BaseMapProps;
    viewBox: readonly [number, number];
    tilted: boolean;
    camera: FloorCamera;
}) {
    const { camera } = props;
    /* while following the player the follow decides the view */
    const holdsView = () => !camera.camRef.current.follow;
    const keepPlace = (from: MapLayer, to: MapLayer, transition: FloorTransition) => {
        if (transition.kind !== 'marry' || !holdsView()) return;
        const held = heldView(from, to, {
            ...camera.stageCenterPoint(),
            zoom: camera.camRef.current.zoom,
        });
        camera.centerOnMapPointAtZoom(held.u, held.v, held.zoom);
    };
    const showFloorIfOff = (to: MapLayer) => {
        if (!holdsView()) return;
        const middle = recentreIfOffFloor(to, props.viewBox, camera.stageCenterPoint());
        if (middle) camera.centerOnMapPoint(middle.u, middle.v, 0);
    };
    const { outgoing } = useFloorCrossfade<BaseMapProps>({
        layer: props.layer,
        snapshot: props.base,
        viewBox: props.viewBox,
        enabled: !props.tilted,
        reducedMotion: prefersReducedMotion(),
        onSwitch: keepPlace,
        onSettled: showFloorIfOff,
    });
    return (
        <FloorLayers
            layer={props.layer}
            outgoing={outgoing}
            shown={<BaseMap {...props.base} />}
            leaving={o => <BaseMap {...leavingProps(o.snapshot)} />}
        />
    );
}

/**
 * The shown floor's layer and, while it fades, the one just left. Each is keyed on its floor, so a
 * second tap mid-fade makes new elements and both animations start again from the top (the held
 * layer at full strength, the incoming one from nothing) rather than carrying on part way.
 */
export function FloorLayers<S>(props: {
    layer: MapLayer;
    outgoing: Outgoing<S> | null;
    shown: ReactNode;
    leaving: (o: Outgoing<S>) => ReactNode;
}) {
    const { outgoing } = props;
    return (
        <>
            <div
                key={props.layer.id}
                className={`map-floor-layer${outgoing ? ' is-fading-in' : ''}`}
                style={outgoing ? FADE_STYLE : undefined}
            >
                {props.shown}
            </div>
            {outgoing && (
                <div
                    key={`leaving-${outgoing.layer.id}`}
                    className="map-floor-layer is-leaving"
                    aria-hidden="true"
                    style={{ ...FADE_STYLE, transform: outgoing.transform ?? undefined }}
                >
                    {props.leaving(outgoing)}
                </div>
            )}
        </>
    );
}
