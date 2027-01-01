import type { ReactNode } from 'react';
import { withModePicked } from './map-mode.js';
import { followOwn } from './followOwn.js';
import { CameraTools, RouteBanner } from './MapChrome.js';
import { MapZoomButton } from './MapZoomButton.js';
import { useNoMapYet } from './MapFloorUnvisited.js';
import type { MapPartProps } from './MapPanelParts.js';

type Note = { text: string; retry: (() => void) | null };

function MapNote({ note }: { note: Note | null }) {
    return note === null ? null : (
        <div className="map-nav-problem" role="status">
            {note.text}
            {note.retry && (
                <button type="button" className="map-nav-retry" onClick={note.retry}>
                    Retry
                </button>
            )}
        </div>
    );
}

/** The notes over the camera tools: the build's, why the picture isn't drawn, why routes are off, and the route banner. */
function MapBarNotes(props: {
    mapsBuild: string | null;
    pictureProblem: Note | null;
    navProblem: Note | null;
    banner: ReactNode;
}) {
    const { mapsBuild, navProblem } = props;
    return (
        <div className="map-bar-notes">
            {mapsBuild && (
                <div className="map-nav-problem" role="status">
                    {mapsBuild}
                </div>
            )}
            <MapNote note={props.pictureProblem} />
            <MapNote note={navProblem} />
            {props.banner}
        </div>
    );
}

/* Follow on another place's map goes back to the player: their press, made where no Follow is */
const pressedOnVisit = (camera: MapPartProps['v']['camera'], onFollow: () => void) => () => {
    camera.followPress.current = 'on';
    onFollow();
};

/** The route banner (wayfinding compass and distance) and the camera tools. */
export function MapBottomBar({
    p,
    v,
    el,
    bannerLabel,
    wayfinding,
    onCenter,
    navProblem,
    baseMap,
    activeLayer,
    playerLayer,
    onShowOwn,
}: Pick<MapPartProps, 'p' | 'v' | 'el' | 'activeLayer' | 'playerLayer' | 'baseMap'> & {
    /** back to the player's own floor (Follow on another floor, MAP-601) */
    onShowOwn: () => void;
    bannerLabel: string | null;
    wayfinding: boolean;
    onCenter: () => void;
    /** why walking routes are off on this map (MAP-14), and a retry when trying again may work */
    navProblem: Note | null;
}) {
    const { camera, hudState, base } = v;
    /* every floor held back: Tilt, Render and Follow have nothing to act on (MAP-582) */
    const noMap = useNoMapYet(p, activeLayer, v);
    return (
        <div className="map-bar-bottom">
            {!noMap && hudState.steps > 1 && (
                <MapZoomButton
                    step={hudState.step}
                    steps={hudState.steps}
                    onTap={camera.cycleZoom}
                />
            )}
            <MapBarNotes
                /* MAP-17: once, not per floor */
                mapsBuild={p.mapsBuild}
                pictureProblem={baseMap.pictureProblem}
                navProblem={navProblem}
                banner={
                    bannerLabel && (
                        <RouteBanner
                            label={bannerLabel}
                            wayfinding={wayfinding}
                            arrowRef={el.wayfindArrow}
                            distanceRef={el.wayfindDist}
                            onCenter={onCenter}
                            onClear={p.onClearOverlay}
                        />
                    )
                }
            />
            {!noMap && (
                <CameraTools
                    hasMeshLayer={base.hasMeshLayer}
                    isTiltedOrRotated={v.isTiltedOrRotated}
                    angles={v.angles3d}
                    setAngles={v.setAngles3d}
                    modes={base.modes}
                    mode={base.mode}
                    onChangeMode={mapMode =>
                        p.onChangeMapOptions(
                            withModePicked(p.mapOptions, mapMode, activeLayer.opensAs),
                        )
                    }
                    follow={hudState.follow}
                    onToggleFollow={
                        p.viewing
                            ? pressedOnVisit(camera, p.viewing.onFollow)
                            : followOwn(
                                  camera,
                                  hudState.follow,
                                  activeLayer.id !== playerLayer.id,
                                  onShowOwn,
                              )
                    }
                    zoomPct={hudState.zoomPct}
                    offMiddle={hudState.offMiddle}
                    onResetView={camera.resetView}
                />
            )}
        </div>
    );
}
