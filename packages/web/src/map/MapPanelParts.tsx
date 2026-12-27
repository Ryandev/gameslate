import { viewportClass, withMapMode } from './map-mode.js';
import { MapStatusBars } from './MapStatusBars.js';
import { useLayoutEffect } from 'react';
import { baseMapProps, useBaseMap } from './useBaseMap.js';
import { guard, spoilerKey, type MapLayer, type NavLink } from '@gameslate/sdk';
import { IconClose } from '../icons.js';
import { RevealButton } from '../widgets/Spoilers.js';
import type { NavMap } from '../nav/navMap.js';
import { FloorChangeTags, type FloorTags } from './MapFloorTags.js';
import { floorsNamedAsButtons } from './floor-names.js';
import { getLandmarkDoneState } from '../ai/llm.js';
import { MapOverlay, RouteWaypoints } from './MapLayers.js';
import { MapBaseFloors } from './MapBaseFloors.js';
import { ViewportCellMarks } from './MapCellMarks.js';
import { cellListOptions } from './map-cell-lists.js';
import { localPinArt, MapMarkers, type PinGrouping } from './MapMarkers.js';
import { usePlaceNamesDrawn } from './MapPlaceNames.js';
import { groupTapZoom } from './map-clusters.js';
import { arrangeMapLabels } from './map-labels.js';
import { CameraTools, MapTopBar, RouteBanner } from './MapChrome.js';
import { MapFloorUnvisited } from './MapFloorUnvisited.js';
import { MapOptionsPopover, pinCategoryOptions } from './MapOptions.js';
import type { MapPanelProps } from './map-types.js';
import { actorsOfCard, enemyBarsFor } from './cardActor.js';
import { NoteEditor } from '../notes/NoteEditor.js';
import { draftOnFloor } from '../notes/note-draft.js';
import { NudgeCard } from '../chat/NudgeCard.js';
import { routeAllFor } from '../nav/routeAll.js';
import { pinsToRoute } from '../spoilers/pinSpoilers.js';
import { SpotPopover } from './SpotPopover.js';
import { openPins, type MapPopovers } from '../hooks/useMapPopovers.js';
import type { MapElements } from '../hooks/useMapRouting.js';
import type { useMapView } from '../hooks/useMapView.js';
import type { useVisiblePins } from '../hooks/useVisiblePins.js';

/* The map panel's blocks, each drawn from the panel's props and what its hooks worked out. */

/* Pins closer than this on screen group into a count bubble, below the player's chosen zoom. */
const GROUP_RADIUS_PX = 40;

/** How pins group at the current zoom, or null once zoomed in (or before the map has a size). */
export function pinGrouping(
    v: Pick<MapView, 'hudState' | 'camera' | 'view3d'>,
    belowZoom: number,
): PinGrouping | null {
    const zoom = v.hudState.zoomPct / 100;
    const viewportPx = v.camera.geomRef.current.vpW;
    if (zoom >= belowZoom || viewportPx <= 0) return null;
    return {
        radius: (GROUP_RADIUS_PX * v.view3d.vbW) / (viewportPx * zoom),
        onZoomTo: (u, x) => v.camera.centerOnMapPoint(u, x, groupTapZoom(belowZoom)),
    };
}

type MapView = ReturnType<typeof useMapView>;
type VisiblePins = ReturnType<typeof useVisiblePins>;

export interface MapPartProps {
    p: MapPanelProps;
    activeLayer: MapLayer;
    /** the floor the player is on (the shown one may be another) */
    playerLayer: MapLayer;
    v: MapView;
    pins: VisiblePins;
    pop: MapPopovers;
    el: MapElements;
}

/** The floor tabs and buttons along the top, and the options popover they open. */
export function MapChromeLayer({
    p,
    activeLayer,
    playerLayer,
    floors,
    pop,
    pins,
    v,
    manualLayerId,
    setManualLayerId,
}: Pick<MapPartProps, 'p' | 'activeLayer' | 'playerLayer' | 'pop' | 'pins' | 'v'> & {
    /** the floors the list draws (SPOILERS-36) */
    floors: readonly MapLayer[];
    manualLayerId: string | null;
    setManualLayerId: (id: string | null) => void;
}) {
    const { mapOptions, gameId } = p;
    const namesDrawn = usePlaceNamesDrawn(activeLayer).length > 0;
    return (
        <>
            <MapTopBar
                floors={floors}
                activeFloorId={activeLayer.id}
                onSelectFloor={id => setManualLayerId(manualLayerId === id ? null : id)}
                noteActive={Boolean(pop.noteDraft)}
                onNote={pop.toggleNewNote}
                nudgeActive={Boolean(p.nudgeCard || p.activeTrail?.trail?.nudgeOnly)}
                onNudge={() => {
                    pop.closeAll();
                    p.onRequestNudge();
                }}
                place={p.place}
                optionsOpen={p.optionsOpen}
                onToggleOptions={p.onToggleOptions}
            >
                <MapStatusBars p={p} />
                <MapFloorUnvisited
                    p={p}
                    activeLayer={activeLayer}
                    playerLayer={playerLayer}
                    v={v}
                />
            </MapTopBar>
            {p.optionsOpen && (
                <MapOptionsPopover
                    options={mapOptions}
                    onChange={p.onChangeMapOptions}
                    modes={v.base.modes}
                    hasPlaceNames={namesDrawn}
                    hasHealthBars={p.gameState?.enemies?.some(e => e.health) ?? false}
                    hasLevelBar={p.catalogue?.levelProgress !== undefined}
                    hasFloorExits={p.mapConfig.layers.length > 1}
                    hasNextMark={p.catalogue?.walkthrough !== undefined}
                    markedPinCount={p.manualDoneForGame.size}
                    {...pinCategoryOptions(p, pins.categoryShown)}
                    {...cellListOptions(p.cellLists, mapOptions, gameId, p.onChangeMapOptions)}
                    onResetMarkedPins={p.onResetManualPins}
                    onClose={p.onToggleOptions}
                />
            )}
        </>
    );
}

/** A "?" pin's card (SPOILERS-12, SPOILERS-13): its Reveal, and nothing that names it. */
function UnseenPinCard(props: { revealKey: string; onClose: () => void }) {
    return (
        <div className="spot-popover is-unseen" onClick={e => e.stopPropagation()}>
            <div className="pop-title">
                <span className="spot-title-wrap">Not seen yet</span>
                <button
                    type="button"
                    className="close-hit-btn"
                    aria-label="Close"
                    onClick={props.onClose}
                >
                    <IconClose />
                </button>
            </div>
            <RevealButton revealKey={props.revealKey} />
        </div>
    );
}

/** The pin a spot card's link points at: never one the level keeps back (SPOILERS-12). */
function linkedPin(layer: MapLayer, pins: VisiblePins, id: string) {
    const lm = layer.landmarks.find(l => l.id === id);
    return lm && pins.named(lm);
}

/* SPOILERS-72: the pin Next names and its step's title, as the card's waypoint button says them */
export const nextOf = (p: Pick<MapPanelProps, 'nextPinId' | 'nextStepTitle' | 'nextPlaceId'>) =>
    p.nextPinId && p.nextStepTitle
        ? { pinId: p.nextPinId, title: p.nextStepTitle, placeId: p.nextPlaceId ?? undefined }
        : null;

/** What a pin card needs to word a route to a held pin: Next's pin, and the card's place. */
const spotRoute = (
    p: Pick<MapPanelProps, 'nextPinId' | 'nextStepTitle' | 'nextPlaceId' | 'locationId'>,
) => ({
    next: nextOf(p),
    placeId: p.locationId,
});

/* SPOILERS-24: a pin drawn by name whose context is held back offers that context's own Reveal;
 * once pressed, the card opens again on the pin as it now is, context and all */
function heldContextFor(
    spotCard: NonNullable<MapPopovers['spotCard']>,
    locationId: string,
    pins: VisiblePins,
    pop: MapPopovers,
) {
    const shown = spotCard.payload.landmark;
    if (!shown || spotCard.payload.customPin) return null;
    const held = pins.heldContext(shown.id);
    return held
        ? {
              revealKey: (held.field === 'holds' ? spoilerKey.pinHolds : spoilerKey.pinContext)(
                  locationId,
                  held.lm.id,
              ),
              onRevealed: () => pop.openSpotCardForLandmark(held.lm),
          }
        : null;
}

/** The nudge card, the note editor, or a pin's spot card: at most one shows. */
export function MapPopoverLayer({
    p,
    activeLayer,
    playerLayer,
    pop,
    pins,
    nav,
    canPass,
}: Pick<MapPartProps, 'p' | 'activeLayer' | 'playerLayer' | 'pop' | 'pins'> & {
    nav: NavMap | null;
    canPass: (l: NavLink) => boolean;
}) {
    const { gameState, manualDoneForGame, pinRules } = p;
    const { spotCard, noteDraft } = pop;
    /* learned by the app from every state that arrives, a card open or not (MAP-344, MAP-376) */
    const routable = pinsToRoute(pins.landmarks, pins.unseen.ids);
    return (
        <>
            {p.nudgeCard && !spotCard && (
                <NudgeCard
                    card={p.nudgeCard}
                    trail={p.activeTrail?.trail ?? null}
                    position={p.positionRef.current ?? gameState?.position ?? null}
                    unitsPerMeter={p.unitsPerMeter}
                    onTriggerWayfind={p.onTriggerWayfind}
                    onContinueNudgeInChat={p.onContinueNudgeInChat}
                    onUpgradeNudge={p.onUpgradeNudge}
                    onDismissNudgeCard={p.onDismissNudgeCard}
                />
            )}
            {noteDraft && (
                <NoteEditor
                    draft={noteDraft}
                    setDraft={pop.setNoteDraft}
                    titleInputRef={pop.noteTitleInputRef}
                    onSubmit={pop.submitNoteDraft}
                />
            )}
            {pins.unseen.open !== null && (
                <UnseenPinCard
                    revealKey={spoilerKey.pin(p.locationId, pins.unseen.open)}
                    onClose={() => pins.unseen.setOpen(null)}
                />
            )}
            {spotCard && !noteDraft && (
                <SpotPopover
                    spotCard={spotCard}
                    {...spotRoute(p)}
                    heldContext={heldContextFor(spotCard, p.locationId, pins, pop)}
                    actors={actorsOfCard(spotCard.payload.landmark, p, pins.unseen.ids)}
                    setSpotCard={pop.setSpotCard}
                    setNoteDraft={pop.setNoteDraft}
                    noteTitleInputRef={pop.noteTitleInputRef}
                    gameState={gameState}
                    enemyBars={enemyBarsFor(p, p.givesHealth)}
                    manualDoneForGame={manualDoneForGame}
                    pinRules={pinRules}
                    pinCategories={p.pinCategories}
                    onAskAiAboutSpot={p.onAskAiAboutSpot}
                    onContinueNudgeInChat={p.onContinueNudgeInChat}
                    onDeleteCustomPin={p.onDeleteCustomPin}
                    onPlotRouteToLandmark={p.onPlotRouteToLandmark}
                    onTogglePinDone={p.onTogglePinDone}
                    onTriggerWayfind={p.onTriggerWayfind}
                    resolvePin={id => linkedPin(activeLayer, pins, id)}
                    onOpenPin={pop.openSpotCardForLandmark}
                    routeAll={routeAllFor({
                        pin: spotCard.payload.landmark,
                        open: openPins(routable, gameState, manualDoneForGame, pinRules),
                        floors: { shown: activeLayer.id, player: playerLayer.id },
                        categories: p.pinCategories,
                        nav,
                        canPass,
                        from: p.positionRef.current,
                        onRoute: p.onPlotRouteThrough,
                    })}
                />
            )}
        </>
    );
}

/** The map itself: base layer (mesh, render, vector or raw SVG), overlays, route and pins. */
export function MapViewport({
    p,
    activeLayer,
    playerLayer,
    v,
    pins,
    pop,
    el,
    floorTags,
}: MapPartProps & { floorTags: FloorTags }) {
    const { gameState, manualDoneForGame, pinRules } = p;
    const tilted = v.isTiltedOrRotated;
    const baseMap = useBaseMap(p, v, activeLayer, playerLayer);
    /* Each render, labels clear the player as drawn then; a label shown by hover or tap stays over. */
    useLayoutEffect(() => {
        const viewport = el.viewport.current;
        guard(viewport, 'map viewport not mounted after its own render');
        arrangeMapLabels(viewport);
    });
    return (
        <div ref={el.viewport} className={viewportClass(v.base.mode, v.base.modes)}>
            <MapBaseFloors
                layer={activeLayer}
                place={p.mapConfig}
                viewBox={p.mapConfig.viewBox}
                tilted={tilted}
                camera={v.camera}
                base={baseMapProps(p, v, baseMap)}
            />
            <ViewportCellMarks plan={v.vectorFloorplan} view={v.view3d} tilted={tilted} marks={p} />
            <MapOverlay
                view={v.view3d}
                landmarks={pins.landmarks}
                nudgeHighlight={pins.nudgeHighlight}
                walkedLineRef={el.walkedLine}
                routePathRef={el.routePath}
                routeCasingRef={el.routeCasing}
            />
            <RouteWaypoints waypoints={pins.waypoints} view={v.view3d} />
            <MapMarkers
                view={v.view3d}
                npcs={pins.actors.npcs}
                enemies={pins.actors.enemies}
                partners={pins.partners}
                landmarks={pins.landmarks}
                notes={pins.notes}
                noteDraft={draftOnFloor(pop.noteDraft, p.mapConfig.layers, v.view3d.layer.id)}
                categories={p.pinCategories}
                art={localPinArt(p, gameState)}
                isSpotlit={pins.isSpotlighted}
                openId={pop.spotCard?.payload.landmark?.id}
                doneState={lm => getLandmarkDoneState(lm, gameState, manualDoneForGame, pinRules)}
                onOpen={(lm, note) => {
                    if (!pins.unseen.ids.has(lm.id)) return pop.openSpotCardForLandmark(lm, note);
                    /* MAP-34: a "?" pin's card is a popover too */
                    if (p.optionsOpen) p.onToggleOptions();
                    pins.unseen.setOpen(lm.id);
                }}
                playerPinRef={el.playerPin}
                grouping={pinGrouping(v, p.mapOptions.groupPinsBelowZoom)}
                placeNames={p.mapOptions.showPlaceNames !== false}
                unseen={pins.unseen.ids}
                nextActorId={pins.nextActorId}
                nextGoal={pins.nextGoal}
                nextPinId={
                    p.mapOptions.showNextMark === false ? undefined : (p.nextPinId ?? undefined)
                }
            />
            {/* after the pins, so a tag is over them and takes its own tap (MAP-353) */}
            <FloorChangeTags
                {...floorTags}
                layer={activeLayer}
                layers={floorsNamedAsButtons(p.mapConfig.layers, p.place.title)}
                view={v.view3d}
            />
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
    mapsBuild,
}: Pick<MapPartProps, 'p' | 'v' | 'el'> & {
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
                onToggleFollow={p.viewing ? p.viewing.onFollow : camera.toggleFollow}
                zoomPct={hudState.zoomPct}
                onResetView={camera.resetView}
            />
        </div>
    );
}
