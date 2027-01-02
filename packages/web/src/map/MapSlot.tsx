import { useContext, useEffect, useState } from 'react';
import type { Place } from '../app-props.js';
import type { MapLandmark } from '@mabelguide/sdk';
import { REGISTRY_URL, type WaypointAction } from '../settings/appConfig.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { useMapCellMarks } from '../hooks/useMapCellMarks.js';
import { useLeaveViewedAreaOf, useViewedAreaOf } from '../hooks/useViewedArea.js';
import { useGameGaveHealth } from '../hooks/useGameGaveHealth.js';
import { useMapsBuild } from '../hooks/useMapsAsk.js';
import { MapPanel } from './MapPanel.js';
import { nextNamingOfModel } from './nextMark.js';
import { openPlaceOf } from './openPlace.js';
import { useMapWithSharedFloors } from './useMapWithSharedFloors.js';
import { MapPlaceholder, mapBuildFor } from '../panels/ShellChrome.js';
import { rebuildNoticeFor } from '../panels/RebuildNotice.js';
import { FilesAsk, MayChange } from '../panels/PluginFiles.js';
import { MapQuestionNote } from '../panels/MapQuestionNote.js';
import { MapsOwnButton } from '../panels/MapsOwnButton.js';
import type { AskFacts } from '../panels/BuildQuestion.js';
import type { BuildQuestionFacts } from '../panels/buildQuestionRules.js';
import { useHeldPress } from '../panels/useHeldPress.js';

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

/* where the Map says to build (FIRSTRUN-25): its own button below, or another screen */
function buildButtonOf(
    mayChange: boolean,
    own: { kind: string } | null,
    ask: { places: unknown } | null,
    declined: boolean,
) {
    if (!mayChange) return 'elsewhere';
    /* the Map's own button, or MAP-82's "Allow and build" until it is cancelled */
    const drawn = ask ? !declined : own?.kind === 'ask';
    return drawn ? 'below' : 'none';
}

/** The Map where it is shown; it also ends a visit to another place (MAP-310) once the Map is left. */
export function MapHost({ m, place, shown }: { m: AppModel; place: Place; shown: boolean }) {
    useLeaveViewedAreaOf(shown, m);
    /* learned here, which is mounted whatever tab is shown: the Map panel is not, and would miss
     * the states that arrive before it opens (MAP-376) */
    const givesHealth = useGameGaveHealth(m.gameId, m.gameState);
    return shown ? <MapSlot m={m} place={place} givesHealth={givesHealth} /> : null;
}

/** The pin Next marks on the place shown and its step's title (SPOILERS-66). */
export function nextProps(m: AppModel, viewed: Parameters<typeof nextNamingOfModel>[1]) {
    const next = nextNamingOfModel(m, viewed);
    return {
        nextPinId: next?.pinId ?? null,
        nextStepTitle: next?.title ?? null,
        nextPlaceId: next?.placeId ?? null,
    };
}

/** The Map's routes to a pin and from a card, made in the place the Map shows (SPOILERS-75): a
 * pin's id means that place's pin, the player's own where no other place is viewed. */
export function routesIn(
    way: Pick<AppModel['way'], 'plotRouteToLandmark' | 'setWaypointFromAction'>,
    viewed: { locationId?: string } | null | undefined,
) {
    const placeId = viewed?.locationId;
    return {
        onPlotRouteToLandmark: (lm: MapLandmark, floorId?: string) =>
            way.plotRouteToLandmark(lm, placeId, floorId),
        onTriggerWayfind: (act: WaypointAction) => way.setWaypointFromAction(act, true, placeId),
    };
}

type SlotProps = { m: AppModel; place: Place; givesHealth?: boolean };

export function MapSlot({ m, place, givesHealth = false }: SlotProps) {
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
        pins,
        nudge,
        way,
        spot,
    } = m;
    const cells = useMapCellMarks(m);
    /* ITEMS-76: an area the player isn't in, asked for from a step or row: its map, not theirs */
    const viewed = useViewedAreaOf(m);
    const mapConfig = useMapWithSharedFloors(m, viewed);
    return mapConfig ? (
        <MapPanel
            registryBaseUrl={REGISTRY_URL}
            pinRules={pinRules}
            pinCategories={pinCategories}
            unitsPerMeter={pack?.world.unitsPerMeter}
            gameId={gameId}
            {...localAssetProps(localAssets)}
            mapsBuild={m.mapsBuild}
            actorNotes={m.actorNotes}
            locationId={gameState?.locationId ?? ''}
            mapConfig={mapConfig}
            positionRef={live.positionRef}
            trailRef={live.trailRef}
            roomId={gameState?.position?.roomId}
            yCoord={gameState?.position?.y}
            gameState={gameState}
            givesHealth={givesHealth}
            catalogue={pack?.catalogue}
            {...nextProps(m, viewed)}
            manualDoneForGame={pins.manualDoneForGame}
            customPinsForLocation={pins.customPinsForLocation}
            onUpsertCustomPin={pins.upsertPin}
            onDeleteCustomPin={pins.deletePin}
            onTogglePinDone={pins.togglePinDone}
            onResetManualPins={pins.resetManualPins}
            activeObjectiveIds={loc.activeObjectiveIds}
            activeObjectives={loc.activeObjectives}
            difficultyUnknown={loc.difficultyUnknown}
            objectives={gameState?.objectives ?? {}}
            mapOptions={prefs.mapOptions}
            onChangeMapOptions={prefs.setMapOptions}
            optionsOpen={nav.openPanelOptions === 'map'}
            onToggleOptions={() =>
                nav.setOpenPanelOptions(nav.openPanelOptions === 'map' ? null : 'map')
            }
            place={place}
            spotlight={live.spotlight}
            activeTrail={live.activeTrail}
            nudgeCard={nudge.nudgeCard}
            onDismissNudgeCard={nudge.dismissNudge}
            onUpgradeNudge={() => void nudge.runMapNudge(2)}
            onClearOverlay={() => live.broadcastTrail(null)}
            onRequestNudge={() => void nudge.runMapNudge(1)}
            {...routesIn(way, viewed)}
            openPlace={openPlaceOf(m)}
            onPlotRouteThrough={way.plotRouteThrough}
            onContinueNudgeInChat={nudge.continueNudgeInChat}
            {...cells}
            getSpotHint={spot.getSpotHint}
            onAskAiAboutSpot={spot.askAiAboutSpot}
            followMemo={m.shell.followMemo}
            {...viewed}
        />
    ) : (
        <NoMap m={m} />
    );
}

/* the Map's own Build maps: shown while the PC offers it and no ask of MAP-82's stands in its place,
 * and kept up, with the facts pressed, while a press goes and after it is refused, since each yes
 * changes the PC's list under it (FIRSTRUN-91). After a refusal it draws what the PC offers now, and
 * a press sends exactly what is drawn (FIRSTRUN-97). */
function useOwnPress(own: BuildQuestionFacts | null, askStands: boolean, gameId: string | null) {
    const press = useHeldPress<AskFacts>();
    const offered = own?.kind === 'ask' ? own : null;
    const held = press.held?.facts.game.id === gameId ? press.held : null;
    const ownShown =
        held === null ? (askStands ? null : offered) : held.busy ? held.facts : offered;
    /* a refusal is let go once its question is gone or is another game's (FIRSTRUN-99) */
    const stale = press.held !== null && !press.held.busy && (held === null || offered === null);
    const { clear } = press;
    useEffect(() => {
        if (stale) clear();
    }, [stale, clear]);
    return { ownShown, ownPress: press, press };
}

function BuildingElsewhereNote({ title }: { title: string }) {
    return (
        <p className="plugin-job-note">
            Maps for {title} are being built on your PC, one game at a time: this game&apos;s can be
            built when that finishes.
        </p>
    );
}

/** The map's place before a map exists for it: what's missing, and a nudge meanwhile. */
export function NoMap({
    m,
}: {
    m: Pick<
        AppModel,
        | 'gameId'
        | 'gameState'
        | 'pack'
        | 'localAssets'
        | 'loc'
        | 'nudge'
        | 'registryStatus'
        | 'mapsOlderBy'
        | 'shell'
        | 'live'
    >;
}) {
    const { gameState, pack, localAssets, loc, nudge } = m;
    /* a game whose maps the PC builds: its build's progress stands where the map will be */
    const mayChange = useContext(MayChange);
    const {
        job: mapsJob,
        ask,
        refused,
        elsewhere,
        own,
        said,
        api,
    } = useMapsBuild(m.gameId, pack?.buildsAssets === true, mayChange, {
        reading: gameState !== null,
        consent: m.live.consent,
    });
    const [declined, setDeclined] = useState(false);
    const { ownShown, ownPress, press } = useOwnPress(own, ask !== null, m.gameId);
    return (
        <>
            <MapPlaceholder
                locationTitle={loc.locationTitle}
                locationLabel={loc.locMeta?.name ?? gameState?.locationId}
                hasGame={gameState !== null}
                phase={gameState?.phase}
                mapStatus={m.registryStatus}
                mapBuild={mapBuildFor(pack, localAssets.extraction)}
                mapsJob={mapsJob}
                buildButton={buildButtonOf(mayChange, own, ask, declined)}
                nudgeCard={nudge.nudgeCard}
                onNudge={tier => void nudge.runMapNudge(tier)}
            />
            {/* MAP-101: older maps say so here too, the Map's own line being on a map */}
            {rebuildNoticeFor(m)}
            {/* MAP-89: the PC refused the build after "Allow and build": the ask is gone, the reason stays */}
            {refused && !ask && (
                <p className="plugin-job-note is-error" role="alert">
                    {refused}
                </p>
            )}
            {/* MAP-578: one game builds at a time; say whose, so this game's silence has a reason */}
            {elsewhere !== null && <BuildingElsewhereNote title={elsewhere} />}
            {/* FIRSTRUN-12: after a Not now the empty Map keeps its own Build maps button */}
            {ownShown !== null && <MapsOwnButton facts={ownShown} api={api} press={ownPress} />}
            {/* FIRSTRUN-13, 15: said in the page, never in a pop-up */}
            {said && <MapQuestionNote said={said} onOpenGame={m.shell.openGame} />}
            {/* MAP-82: the player hasn't agreed to the files yet, so the PC builds nothing: ask here */}
            {ask && !declined && press.held === null && (
                <div className="empty-panels-card">
                    <FilesAsk
                        places={ask.places}
                        home={ask.home}
                        grants={ask.grants}
                        problem={ask.problem}
                        allowLabel="Allow and build"
                        onAllow={ask.allow}
                        onCancel={() => setDeclined(true)}
                    />
                </div>
            )}
        </>
    );
}
