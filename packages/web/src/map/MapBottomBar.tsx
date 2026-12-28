import { withMapMode } from './map-mode.js';
import { isSharedFloor } from '../session/sharedLayers.js';
import { followOwn } from './followOwn.js';
import { CameraTools, RouteBanner } from './MapChrome.js';
import type { MapPartProps } from './MapPanelParts.js';

/** The route banner (wayfinding compass and distance) and the camera tools. */
export function MapBottomBar({
    p,
    v,
    el,
    bannerLabel,
    wayfinding,
    onCenter,
    navProblem,
    mapsBuild,
    activeLayer,
    onShowOwn,
}: Pick<MapPartProps, 'p' | 'v' | 'el' | 'activeLayer'> & {
    /** back to the player's own floor (Follow on a shared floor, MAP-509) */
    onShowOwn: () => void;
    bannerLabel: string | null;
    wayfinding: boolean;
    onCenter: () => void;
    /** why walking routes are off on this map (MAP-14), and a retry when trying again may work */
    navProblem: { text: string; retry: (() => void) | null } | null;
    /** that older asset code built this game's maps (MAP-17): once, not per floor */
    mapsBuild: string | null;
}) {
    const { camera, hudState, base } = v;
    return (
        <div className="map-bar-bottom">
            <div>
                {mapsBuild && (
                    <div className="map-nav-problem" role="status">
                        {mapsBuild}
                    </div>
                )}
                {navProblem && (
                    <div className="map-nav-problem" role="status">
                        {navProblem.text}
                        {navProblem.retry && (
                            <button
                                type="button"
                                className="map-nav-retry"
                                onClick={navProblem.retry}
                            >
                                Retry
                            </button>
                        )}
                    </div>
                )}
                {bannerLabel && (
                    <RouteBanner
                        label={bannerLabel}
                        wayfinding={wayfinding}
                        arrowRef={el.wayfindArrow}
                        distanceRef={el.wayfindDist}
                        onCenter={onCenter}
                        onClear={p.onClearOverlay}
                    />
                )}
            </div>
            <CameraTools
                hasMeshLayer={base.hasMeshLayer}
                isTiltedOrRotated={v.isTiltedOrRotated}
                angles={v.angles3d}
                setAngles={v.setAngles3d}
                modes={base.modes}
                mode={base.mode}
                onChangeMode={mapMode => p.onChangeMapOptions(withMapMode(p.mapOptions, mapMode))}
                follow={hudState.follow}
                onToggleFollow={
                    p.viewing
                        ? p.viewing.onFollow
                        : followOwn(camera, hudState.follow, isSharedFloor(activeLayer), onShowOwn)
                }
                zoomPct={hudState.zoomPct}
                onResetView={camera.resetView}
            />
        </div>
    );
}
