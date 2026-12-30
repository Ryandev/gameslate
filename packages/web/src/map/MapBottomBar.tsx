import type { ReactNode } from 'react';
import { withModePicked } from './map-mode.js';
import { isSharedFloor } from '../session/sharedLayers.js';
import { followOwn } from './followOwn.js';
import { CameraTools, RouteBanner } from './MapChrome.js';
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
        <div>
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
    onShowOwn,
}: Pick<MapPartProps, 'p' | 'v' | 'el' | 'activeLayer' | 'baseMap'> & {
    /** back to the player's own floor (Follow on a shared floor, MAP-509) */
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
                            ? p.viewing.onFollow
                            : followOwn(
                                  camera,
                                  hudState.follow,
                                  isSharedFloor(activeLayer),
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
