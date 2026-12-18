import type { ReactNode } from 'react';
import { useAppModel, type AppModel } from './hooks/useAppModel.js';

import type { PanelId } from './appConfig.js';

import { MapSlot } from './MapSlot.js';
import { showCellsOnMap } from './map-cell-lists.js';
import { collectiblePinOnMap } from './nudge.js';
import {
    contextNotInStrip,
    guideFor,
    lastPlayedOf,
    logoOf,
    tabTitlesOf,
    tabIconOf,
    type Place,
} from './app-props.js';
import { ChatPanel } from './panels/ChatPanel.js';
import { CollectiblesSheet } from './panels/CollectiblesSheet.js';
import { usePairedPlugins } from './hooks/usePairing.js';
import { SettingsPage } from './panels/SettingsPage.js';
import { InventoryPanel } from './panels/InventoryPanel.js';
import { MissionsPanel } from './panels/MissionsPanel.js';
import { PAGES_WITH_OPTIONS, PageTitleStrip, type PanelChromeProps } from './panels/PanelChrome.js';
import { ReferencePanel } from './panels/ReferencePanel.js';
import { TAB_LABEL, TopBar, pageTitle, type Page } from './panels/ShellChrome.js';
import { StatusStrip } from './widgets/StatusStrip.js';
import { loadedChecklistSets } from './widgets/useCollectibleEntries.js';
import { vitalsFor } from './vitals.js';
import { makeIconUrl } from './widgets/common.js';
import { makeActorPictureSrc } from './actorNotes.js';
import { useApplyTheme } from './theme.js';
import { HostSwitchToast } from './HostSwitchToast.js';
import { limitNeeded, settingsProblem } from './ai-settings.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';
import { StalePageBanner } from './StalePageBanner.js';
import { NoGameBanner, useStreamStatus } from './NoGameBanner.js';
import { PackProblemBanner } from './PackProblemBanner.js';
import { useHostSwitch } from './hooks/useHostSwitch.js';
import { SpoilersProvider } from './widgets/Spoilers.js';
import { type SpoilerSettings } from './panels/SpoilerSection.js';
import { SpoilerQuestion } from './panels/SpoilerFirstOpen.js';
import {
    levelFor,
    revealsFor,
    gameToAskAbout,
    withLevel,
    withoutReveals,
} from './spoiler-prefs.js';

/** Settings' Spoilers section for the game being played (SPOILERS-01, SPOILERS-14). */
function spoilerSettingsOf(m: AppModel): SpoilerSettings {
    const { prefs, gameId } = m;
    const { spoilers, updateSpoilers } = prefs;
    return {
        gameTitle: gameId ? (m.manifest?.title ?? m.pack?.title ?? gameId) : null,
        level: gameId ? levelFor(spoilers, gameId) : spoilers.startLevel,
        revealed: gameId ? revealsFor(spoilers, gameId).length : 0,
        onLevel: level => {
            if (gameId) updateSpoilers(prev => withLevel(prev, gameId, level));
        },
        onHideRevealed: () => {
            if (gameId) updateSpoilers(prev => withoutReveals(prev, gameId));
        },
    };
}

const spoilerQuestionFor = ({ gameId, pack, prefs }: AppModel): string | null =>
    gameToAskAbout(prefs.spoilers, gameId, pack !== undefined);

/** The first-open pop-up, over the whole app (SPOILERS-03). */
function SpoilerQuestionSlot({ m }: { m: AppModel }) {
    return (
        <SpoilerQuestion
            spoilers={m.prefs.spoilers}
            gameId={m.gameId}
            packLoaded={m.pack !== undefined}
            titleOf={gameId => m.manifest?.title ?? m.pack?.title ?? gameId}
            onUpdate={m.prefs.updateSpoilers}
        />
    );
}

function SettingsSlot({ m, titleStrip }: { m: AppModel; titleStrip: ReactNode }) {
    const { prefs, live, gameId, stayAwakeOn, toggleStayAwake, manifest, pack } = m;
    const access = usePairedPlugins();
    return (
        <SettingsPage
            {...access}
            titleStrip={titleStrip}
            connStatus={live.connStatus}
            isGameRunning={live.isGameRunning}
            gameId={gameId}
            gameTitle={manifest?.title ?? pack?.title}
            connectedClients={live.connectedClients}
            stayAwakeOn={stayAwakeOn}
            onToggleStayAwake={() => void toggleStayAwake()}
            llmSettings={prefs.llmSettings}
            onChangeLlmSettings={prefs.setLlmSettings}
            aiUsage={prefs.aiUsage}
            chatOptions={prefs.chatOptions}
            onChangeChatOptions={prefs.setChatOptions}
            spoilers={spoilerSettingsOf(m)}
        />
    );
}

/** What the map needs to know about the player's extracted assets. */
function InventorySlot({ m, chrome }: { m: AppModel; chrome: PanelChromeProps }) {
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
    } = m;
    return (
        <InventoryPanel
            {...chrome}
            pack={pack}
            gameId={gameId}
            gameState={gameState}
            manifest={manifest}
            localIcons={localAssets.icons}
            localImageExt={localAssets.imageExt}
            checklistSets={loadedChecklistSets(collectibleLoad)}
            guide={guideFor(m)}
            options={prefs.inventoryOptions}
            onChangeOptions={prefs.setInventoryOptions}
            contextLabel={contextNotInStrip(loc.contextLabel, m.packViews?.statusStrip ?? null)}
            vitals={vitalsFor(pack, gameState)}
            counters={inventoryCounters}
            sortedItems={sortedInventoryItems}
            onOpenSheet={setCollectSheet}
            onAsk={prompt => void chat.askCompanion(prompt)}
        />
    );
}

function MissionsSlot({ m, chrome }: { m: AppModel; chrome: PanelChromeProps }) {
    const { prefs, shell, live, gameState, pack, manifest, loc, pins, chat, way } = m;
    return (
        <MissionsPanel
            {...chrome}
            pack={pack}
            timelines={m.packViews?.timelines ?? []}
            gameState={gameState}
            manifest={manifest}
            locationTitle={loc.locationTitle}
            contextLabel={loc.contextLabel}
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
            guide={guideFor(m)}
        />
    );
}

function ReferenceSlot({ m, chrome }: { m: AppModel; chrome: PanelChromeProps }) {
    const { prefs, gameState, pack } = m;
    return (
        <ReferencePanel
            {...chrome}
            pack={pack}
            gameState={gameState}
            refOpen={prefs.refOpen}
            onToggleSection={prefs.toggleRefSection}
            guide={guideFor(m)}
            actorNotes={m.actorNotes}
            actorPictureSrc={makeActorPictureSrc(
                m.gameId,
                m.localAssets.actors,
                m.localAssets.imageExt,
                m.localAssets.rev,
            )}
        />
    );
}

function ChatSlot({ m, chrome }: { m: AppModel; chrome: PanelChromeProps }) {
    const { prefs, live, nav, setActivePanel, manifest, pack, loc, chat, way, contextualPrompts } =
        m;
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
            draft={chat.inputDraft}
            onChangeDraft={chat.setInputDraft}
            chatLogRef={chat.chatLogRef}
            composerInputRef={chat.composerInputRef}
            activeTrail={live.activeTrail}
            mapEnabled={nav.enabledPanels.includes('map')}
            onShowMap={() => setActivePanel('map')}
            onSetWaypoint={act => way.setWaypointFromAction(act)}
            onClearTrail={() => live.broadcastTrail(null)}
            contextualPrompts={contextualPrompts}
            askCompanion={chat.askCompanion}
            aiReady={settingsProblem(prefs.llmSettings) === null}
            aiNeedsLimit={limitNeeded(prefs.llmSettings)}
            onOpenSettings={m.openSettings}
        />
    );
}

function CurrentPanel({
    m,
    currentPanel,
    chrome,
    place,
}: {
    m: AppModel;
    currentPanel: PanelId;
    chrome: PanelChromeProps;
    place: Place;
}) {
    return (
        <main className="fm-main">
            {currentPanel === 'map' && <MapSlot m={m} place={place} />}
            {currentPanel === 'inventory' && <InventorySlot m={m} chrome={chrome} />}
            {currentPanel === 'missions' && <MissionsSlot m={m} chrome={chrome} />}
            {currentPanel === 'reference' && <ReferenceSlot m={m} chrome={chrome} />}
            {currentPanel === 'chat' && <ChatSlot m={m} chrome={chrome} />}
        </main>
    );
}

function CollectibleSheetSlot({ m }: { m: AppModel }) {
    const {
        prefs,
        shell,
        gameState,
        setActivePanel,
        manifest,
        loc,
        locMap,
        collectibleLoad,
        setCollectSheet,
        chat,
        way,
        pack,
    } = m;
    const sheetSet = pack?.catalogue.collectibles.find(c => c.id === shell.collectSheet);
    if (!(
        pack &&
        shell.collectSheet &&
        sheetSet &&
        gameState &&
        collectibleLoad.status === 'ready'
    ))
        return null;
    return (
        <CollectiblesSheet
            set={sheetSet}
            entries={collectibleLoad.bySet[sheetSet.id] ?? []}
            gameState={gameState}
            manifest={manifest}
            locationTitle={loc.locationTitle}
            hintTier={prefs.chatOptions.hintTier}
            chatEnabled={m.nav.enabledPanels.includes('chat')}
            collectiblePin={entry => collectiblePinOnMap(locMap, gameState.locationId, entry)}
            onSetWaypoint={act => way.setWaypointFromAction(act)}
            onShowChat={() => setActivePanel('chat')}
            askCompanion={chat.askCompanion}
            hideFound={prefs.inventoryOptions.hideFound}
            onClose={() => setCollectSheet(null)}
            onShowCells={cells =>
                showCellsOnMap({
                    cells,
                    setId: sheetSet.id,
                    gameId: m.gameId,
                    locationId: gameState.locationId,
                    options: prefs.mapOptions,
                    setMapOptions: prefs.setMapOptions,
                    focusCells: shell.focusCells,
                    closeSheet: () => setCollectSheet(null),
                    showMap: () => setActivePanel('map'),
                })
            }
            catalogue={pack.catalogue}
            guide={guideFor(m)}
            iconUrl={makeIconUrl(m.gameId, m.localAssets.icons, m.localAssets.imageExt)}
        />
    );
}

/** The panel in front and the page shown: with every panel hidden, Settings is the one page
 * left, where they're turned back on. */
function pageShown(enabled: readonly PanelId[], active: PanelId, settingsOpen: boolean) {
    const currentPanel: PanelId = enabled.includes(active) ? active : (enabled[0] ?? 'map');
    const page: Page = settingsOpen || enabled.length === 0 ? 'settings' : currentPanel;
    return { currentPanel, page };
}

/** The page under the bar, every part of it reading the game's spoiler level (SPOILERS-05);
 * while a game opened here for the first time asks for its level, no page of it is drawn behind
 * the pop-up (SPOILERS-03). */
function PageBody(props: {
    m: AppModel;
    page: Page;
    currentPanel: PanelId;
    chrome: PanelChromeProps;
    place: Place;
}) {
    const { m, page, chrome } = props;
    const askSpoilersFor = spoilerQuestionFor(m);
    return (
        <SpoilersProvider value={m.spoilers}>
            {page === 'settings' ? (
                <SettingsSlot m={m} titleStrip={chrome.titleStrip} />
            ) : askSpoilersFor ? (
                <main className="fm-main" />
            ) : (
                <CurrentPanel
                    m={m}
                    currentPanel={props.currentPanel}
                    chrome={chrome}
                    place={props.place}
                />
            )}
            <CollectibleSheetSlot m={m} />
        </SpoilersProvider>
    );
}

export function App() {
    const m = useAppModel();
    const { toastMsg, nav, setActivePanel, loc, openSettings, shell } = m;
    const hostSwitch = useHostSwitch();
    const stream = useStreamStatus(m.live.connStatus, m.live.isGameRunning);
    useApplyTheme(m.pack?.theme);
    const toast = (
        <>
            {toastMsg && <div className="floating-toast">{toastMsg}</div>}
            <HostSwitchToast
                state={hostSwitch.state}
                onCheck={() => void hostSwitch.check()}
                onDismiss={hostSwitch.dismiss}
            />
        </>
    );

    const { currentPanel, page } = pageShown(
        nav.enabledPanels,
        nav.activePanel,
        shell.showGlobalSettings,
    );
    /* SHELL-08: every page but the Map opens with its title, and its options there, first in
     * the page's own scrolling column */
    const strip = m.packViews?.statusStrip ?? null;
    /* SHELL-14: a pack's status strip (MM's clock) is drawn on Items alone, under its title, never
     * pinned under the bar (the maintainer, 2026-12-10) */
    const titleStrip =
        page === 'map' ? null : (
            <>
                <PageTitleStrip
                    openPanelOptions={nav.openPanelOptions}
                    setOpenPanelOptions={nav.setOpenPanelOptions}
                    title={pageTitle(page, tabTitlesOf(m))}
                    optionsFor={
                        page !== 'settings' && PAGES_WITH_OPTIONS.has(page)
                            ? { id: page, label: TAB_LABEL[page] }
                            : null
                    }
                />
                {strip && page === 'inventory' ? <StatusStrip view={strip} /> : null}
            </>
        );
    const chrome: PanelChromeProps = {
        openPanelOptions: nav.openPanelOptions,
        setOpenPanelOptions: nav.setOpenPanelOptions,
        titleStrip,
    };
    const select = (next: Page) => {
        if (next === 'settings') return openSettings();
        shell.setShowGlobalSettings(false);
        setActivePanel(next);
    };
    const lastPlayed = lastPlayedOf(m, stream);
    const place: Place = { title: loc.locationTitle, lastPlayed: lastPlayed !== null };

    return (
        <div className="fm-shell is-tabbed-shell">
            <TopBar
                enabledPanels={nav.enabledPanels}
                current={page}
                onSelect={select}
                onOpenSettings={openSettings}
                logo={logoOf(m)}
                tabIconSrc={tabIconOf(m)}
                titles={tabTitlesOf(m)}
            />

            <StalePageBanner stale={m.live.pageIsStale} />
            <UnreadGameBanner detail={m.live.unsupportedGame} gameRunning={m.live.isGameRunning} />
            <NoGameBanner
                stream={stream}
                connStatus={m.live.connStatus}
                gameUnread={m.live.unsupportedGame !== null}
                lastPlayed={lastPlayed}
            />
            <PackProblemBanner load={m.packLoad} assetProblems={m.assetProblems} />

            <PageBody m={m} page={page} currentPanel={currentPanel} chrome={chrome} place={place} />
            {toast}
            <SpoilerQuestionSlot m={m} />
        </div>
    );
}
