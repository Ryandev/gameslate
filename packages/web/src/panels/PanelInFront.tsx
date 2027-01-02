import { contextNotInStrip, guideFor, type Place } from '../app-props.js';
import { aiAsk } from '../chat/canAsk.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { MapHost } from '../map/MapSlot.js';
import { makeActorPictureSrc } from '../notes/actorNotes.js';
import type { PanelId } from '../settings/appConfig.js';
import { vitalsFor } from '../vitals.js';
import { loadedChecklistSets } from '../widgets/useCollectibleEntries.js';
import { ChatBusySlot } from './AiBusyCard.js';
import { ChatPanel } from './ChatPanel.js';
import { InventoryPanel } from './InventoryPanel.js';
import { MissionsPanel } from './MissionsPanel.js';
import type { PanelChromeProps } from './PanelChrome.js';
import { rebuildNoticeFor } from './RebuildNotice.js';
import { ReferencePanel } from './ReferencePanel.js';
import { actorsWaitOf } from '../manual/actorsWait.js';
import { useMapsJob } from '../hooks/useMapsJob.js';

/** One of the five panels, with what it needs of the app model. */
export function PanelInFront(props: {
    app: AppModel;
    panel: PanelId;
    chrome: PanelChromeProps;
    place: Place;
}) {
    const { app, panel, chrome, place } = props;
    return (
        <main className="fm-main">
            {/* mounted whichever panel is in front: it learns from every state (MAP-376) */}
            <MapHost m={app} place={place} shown={panel === 'map'} />
            {panel === 'inventory' && <InventorySlot app={app} chrome={chrome} />}
            {panel === 'missions' && <MissionsSlot app={app} chrome={chrome} />}
            {panel === 'reference' && <ReferenceSlot app={app} chrome={chrome} />}
            {panel === 'chat' && <ChatSlot app={app} chrome={chrome} />}
        </main>
    );
}

function InventorySlot({ app, chrome }: { app: AppModel; chrome: PanelChromeProps }) {
    const {
        prefs,
        gameId,
        gameState,
        pack,
        manifest,
        localAssets,
        loc,
        collectibleLoad,
        setCollectSheet,
        chat,
        inventoryCounters,
        sortedInventoryItems,
    } = app;
    return (
        <InventoryPanel
            {...chrome}
            rebuildNotice={rebuildNoticeFor(app)}
            pack={pack}
            packLoading={app.packLoad.loading}
            gameId={gameId}
            gameState={gameState}
            manifest={manifest}
            localIcons={localAssets.icons}
            localImageExt={localAssets.imageExt}
            checklistSets={loadedChecklistSets(collectibleLoad)}
            guide={guideFor(app)}
            options={prefs.inventoryOptions}
            onChangeOptions={prefs.setInventoryOptions}
            contextLabel={contextNotInStrip(loc.contextLabel, app.packViews?.statusStrip ?? null)}
            vitals={vitalsFor(pack, gameState)}
            counters={inventoryCounters}
            sortedItems={sortedInventoryItems}
            onOpenSheet={setCollectSheet}
            onAsk={prompt => void chat.askCompanion(prompt)}
        />
    );
}

function MissionsSlot({ app, chrome }: { app: AppModel; chrome: PanelChromeProps }) {
    const { prefs, shell, live, gameState, pack, manifest, loc, pins, chat, way } = app;
    return (
        <MissionsPanel
            {...chrome}
            pack={pack}
            packLoading={app.packLoad.loading}
            timelines={app.packViews?.timelines ?? []}
            gameState={gameState}
            manifest={manifest}
            locationTitle={loc.locationTitle}
            options={prefs.missionsOptions}
            onChangeOptions={prefs.setMissionsOptions}
            subTab={shell.missionsSubTab}
            onChangeSubTab={shell.setMissionsSubTab}
            activeObjectives={loc.activeObjectives}
            pinnableObjectiveIds={loc.pinnableObjectiveIds}
            spotlight={live.spotlight}
            activeTrail={live.activeTrail}
            sendSpotlight={way.sendSpotlight}
            askCompanion={chat.askCompanion}
            customPins={pins.customPinsForGame}
            onPlotRouteToLandmark={way.plotRouteToLandmark}
            guide={guideFor(app)}
        />
    );
}

function ReferenceSlot({ app, chrome }: { app: AppModel; chrome: PanelChromeProps }) {
    const { prefs, gameState, pack } = app;
    const waits = pack?.catalogue.actorNotes?.reference !== undefined && app.actorNotes === null;
    const job = useMapsJob(app.gameId, waits && pack?.buildsAssets === true);
    const actorsWait = pack
        ? actorsWaitOf({
              pack,
              actorNotes: app.actorNotes,
              extraction: app.localAssets.extraction,
              job,
          })
        : null;
    return (
        <ReferencePanel
            {...chrome}
            actorsWait={actorsWait}
            rebuildNotice={rebuildNoticeFor(app)}
            pack={pack}
            packLoading={app.packLoad.loading}
            gameState={gameState}
            refOpen={prefs.refOpen}
            onToggleSection={prefs.toggleRefSection}
            guide={guideFor(app)}
            actorNotes={app.actorNotes}
            enemyFocus={app.enemyFocus}
            onEnemyApplied={app.enemyApplied}
            actorPictureSrc={makeActorPictureSrc(
                app.gameId,
                app.localAssets.actors,
                app.localAssets.imageExt,
                app.localAssets.rev,
            )}
        />
    );
}

export function ChatSlot({ app, chrome }: { app: AppModel; chrome: PanelChromeProps }) {
    const { prefs, live, nav, setActivePanel, manifest, pack, loc, chat, way, contextualPrompts } =
        app;
    return (
        <ChatPanel
            {...chrome}
            gameTitle={manifest?.title ?? pack?.title}
            locationTitle={loc.locationTitle}
            options={prefs.chatOptions}
            onChangeOptions={prefs.setChatOptions}
            turns={chat.chatTurns}
            onClearChat={chat.clearChat}
            streaming={chat.streaming}
            busyCard={<ChatBusySlot chat={chat} prefs={prefs} />}
            draft={chat.inputDraft}
            onChangeDraft={chat.setInputDraft}
            chatLogRef={chat.chatLogRef}
            composerInputRef={chat.composerInputRef}
            activeTrail={live.activeTrail}
            mapEnabled={nav.enabledPanels.includes('map')}
            onShowMap={() => setActivePanel('map')}
            onSetWaypoint={action => way.setWaypointFromAction(action)}
            onClearTrail={() => live.broadcastTrail(null)}
            contextualPrompts={contextualPrompts}
            askCompanion={chat.askCompanion}
            aiReady={aiAsk(prefs.llmSettings).setUp}
            aiNeedsLimit={aiAsk(prefs.llmSettings).needsLimit}
            onOpenSettings={app.openSettings}
        />
    );
}
