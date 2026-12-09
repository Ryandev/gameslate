import type { Place } from './app-props.js';
import { REGISTRY_URL } from './appConfig.js';
import type { AppModel } from './hooks/useAppModel.js';
import { MapPanel } from './MapPanel.js';
import type { PanelChromeProps } from './panels/PanelChrome.js';
import { MapPlaceholder, mapBuildFor } from './panels/ShellChrome.js';

function localAssetProps(a: AppModel['localAssets']) {
    return {
        localMapLayers: a.maps,
        localMeshes: a.meshes,
        localNavs: a.navs,
        localAssetsRev: a.rev,
        localImageExt: a.imageExt,
        localActors: a.actors,
        localIcons: a.icons,
    };
}

export function MapSlot({
    m,
    chrome,
    place,
}: {
    m: AppModel;
    chrome: PanelChromeProps;
    place: Place;
}) {
    const {
        prefs,
        live,
        gameId,
        gameState,
        pack,
        pinRules,
        pinCategories,
        nav,
        localAssets,
        loc,
        locMap,
        pins,
        nudge,
        way,
        spot,
        openSettings,
    } = m;
    return locMap ? (
        <MapPanel
            registryBaseUrl={REGISTRY_URL}
            pinRules={pinRules}
            pinCategories={pinCategories}
            unitsPerMeter={pack?.world.unitsPerMeter}
            gameId={gameId}
            {...localAssetProps(localAssets)}
            locationId={gameState?.locationId ?? ''}
            mapConfig={locMap}
            positionRef={live.positionRef}
            trailRef={live.trailRef}
            roomId={gameState?.position?.roomId}
            yCoord={gameState?.position?.y}
            gameState={gameState}
            manualDoneForGame={pins.manualDoneForGame}
            customPinsForLocation={pins.customPinsForLocation}
            onUpsertCustomPin={pins.upsertPin}
            onDeleteCustomPin={pins.deletePin}
            onTogglePinDone={pins.togglePinDone}
            onResetManualPins={pins.resetManualPins}
            activeObjectiveIds={loc.activeObjectiveIds}
            objectives={gameState?.objectives ?? {}}
            mapOptions={prefs.mapOptions}
            onChangeMapOptions={prefs.setMapOptions}
            optionsOpen={nav.openPanelOptions === 'map'}
            onToggleOptions={() =>
                nav.setOpenPanelOptions(nav.openPanelOptions === 'map' ? null : 'map')
            }
            standaloneSinglePanel={chrome.isSinglePanel}
            optionsInPage={chrome.optionsInPage}
            place={place}
            onOpenGlobalSettings={openSettings}
            spotlight={live.spotlight}
            activeTrail={live.activeTrail}
            nudgeCard={nudge.nudgeCard}
            onDismissNudgeCard={nudge.dismissNudge}
            onUpgradeNudge={() => void nudge.runMapNudge(2)}
            onClearOverlay={() => live.broadcastTrail(null)}
            onRequestNudge={() => void nudge.runMapNudge(1)}
            onPlotRouteToLandmark={way.plotRouteToLandmark}
            onPlotRouteThrough={way.plotRouteThrough}
            onTriggerWayfind={act => way.setWaypointFromAction(act, true)}
            onContinueNudgeInChat={nudge.continueNudgeInChat}
            getSpotHint={spot.getSpotHint}
            onAskAiAboutSpot={spot.askAiAboutSpot}
        />
    ) : (
        <NoMap m={m} chrome={chrome} />
    );
}

/** The map's place before a map exists for it: what's missing, and a nudge meanwhile. */
function NoMap({ m, chrome }: { m: AppModel; chrome: PanelChromeProps }) {
    const { gameState, pack, localAssets, loc, nudge, openSettings } = m;
    return (
        <MapPlaceholder
            isSinglePanel={chrome.isSinglePanel}
            onOpenSettings={openSettings}
            locationTitle={loc.locationTitle}
            locationLabel={loc.locMeta?.name ?? gameState?.locationId}
            hasGame={gameState !== null}
            mapStatus={m.registryStatus}
            mapBuild={mapBuildFor(pack, localAssets.extraction)}
            nudgeCard={nudge.nudgeCard}
            onNudge={tier => void nudge.runMapNudge(tier)}
        />
    );
}
