import { useAppModel, type AppModel } from './hooks/useAppModel.js';

import type { PanelId } from './appConfig.js';

import { MapSlot } from './MapSlot.js';
import { collectiblePinOnMap } from './nudge.js';
import {
    guideFor,
    lastPlayedOf,
    logoOf,
    plateTitlesOf,
    tabIconOf,
    type Place,
} from './app-props.js';
import { ChatPanel } from './panels/ChatPanel.js';
import { CollectiblesSheet } from './panels/CollectiblesSheet.js';
import { usePlugins } from './hooks/usePlugins.js';
import { SettingsPage } from './panels/SettingsPage.js';
import { InventoryPanel } from './panels/InventoryPanel.js';
import { MissionsPanel } from './panels/MissionsPanel.js';
import type { PanelChromeProps } from './panels/PanelChrome.js';
import { ReferencePanel } from './panels/ReferencePanel.js';
import { TopBar, type Page } from './panels/ShellChrome.js';
import { StatusStrip } from './widgets/StatusStrip.js';
import { loadedChecklistSets } from './widgets/useCollectibleEntries.js';
import { VitalsStrip } from './widgets/VitalsStrip.js';
import { vitalsFor } from './vitals.js';
import { useApplyTheme } from './theme.js';
import { HostSwitchToast } from './HostSwitchToast.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';
import { NoGameBanner, useStreamStatus } from './NoGameBanner.js';
import { PackProblemBanner } from './PackProblemBanner.js';
import { useHostSwitch } from './hooks/useHostSwitch.js';

function SettingsSlot({ m }: { m: AppModel }) {
    const {
        prefs,
        shell,
        serverLlm,
        live,
        gameId,
        nav,
        panels,
        stayAwakeOn,
        toggleStayAwake,
        manifest,
        pack,
    } = m;
    const plugins = usePlugins(true, prefs.pairingToken);
    return (
        <SettingsPage
            connStatus={live.connStatus}
            isGameRunning={live.isGameRunning}
            gameId={gameId}
            gameTitle={manifest?.title ?? pack?.title}
            connectedClients={live.connectedClients}
            panels={panels}
            panelAvailable={nav.panelAvailable}
            onChangePanels={nav.updatePanels}
            sharePreset={shell.sharePreset}
            onChangeSharePreset={shell.setSharePreset}
            stayAwakeOn={stayAwakeOn}
            onToggleStayAwake={() => void toggleStayAwake()}
            pairingToken={prefs.pairingToken}
            onChangePairingToken={prefs.setPairingToken}
            llmSettings={prefs.llmSettings}
            onChangeLlmSettings={prefs.setLlmSettings}
            serverLlm={serverLlm}
            chatOptions={prefs.chatOptions}
            onChangeChatOptions={prefs.setChatOptions}
            showAdvancedAi={shell.showAdvancedAi}
            onToggleAdvancedAi={() => shell.setShowAdvancedAi(v => !v)}
            plugins={plugins}
            panelTitles={plateTitlesOf(m) ?? undefined}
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
            checklistSets={loadedChecklistSets(collectibleLoad)}
            guide={guideFor(m)}
            options={prefs.inventoryOptions}
            onChangeOptions={prefs.setInventoryOptions}
            locationTitle={loc.locationTitle}
            contextLabel={loc.contextLabel}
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
            {currentPanel === 'map' && <MapSlot m={m} chrome={chrome} place={place} />}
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
        panels,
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
    if (!(shell.collectSheet && sheetSet && gameState && collectibleLoad.status === 'ready'))
        return null;
    return (
        <CollectiblesSheet
            set={sheetSet}
            entries={collectibleLoad.bySet[sheetSet.id] ?? []}
            gameState={gameState}
            manifest={manifest}
            locationTitle={loc.locationTitle}
            hintTier={prefs.chatOptions.hintTier}
            chatEnabled={panels.chat}
            collectiblePin={entry => collectiblePinOnMap(locMap, gameState.locationId, entry)}
            onSetWaypoint={act => way.setWaypointFromAction(act)}
            onShowChat={() => setActivePanel('chat')}
            askCompanion={chat.askCompanion}
            onClose={() => setCollectSheet(null)}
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

    const plateTitles = plateTitlesOf(m);
    /* with plates every screen has two pages at least (a panel and Settings), so the bar shows */
    const isSinglePanel =
        plateTitles === null && nav.enabledPanels.length === 1 && !shell.showGlobalSettings;
    const chrome: PanelChromeProps = {
        isSinglePanel,
        openPanelOptions: nav.openPanelOptions,
        setOpenPanelOptions: nav.setOpenPanelOptions,
        onOpenGlobalSettings: openSettings,
        optionsInPage: plateTitles !== null,
    };
    const { currentPanel, page } = pageShown(
        nav.enabledPanels,
        nav.activePanel,
        shell.showGlobalSettings,
    );
    const select = (next: Page) => {
        if (next === 'settings') return openSettings();
        shell.setShowGlobalSettings(false);
        setActivePanel(next);
    };
    const strip = m.packViews?.statusStrip ?? null;
    const vitals = vitalsFor(m.pack, m.gameState);
    const lastPlayed = lastPlayedOf(m, stream);
    const place: Place = { title: loc.locationTitle, lastPlayed: lastPlayed !== null };

    return (
        <div className={`fm-shell ${isSinglePanel ? 'is-single-shell' : 'is-tabbed-shell'}`}>
            {!isSinglePanel && (
                <TopBar
                    enabledPanels={nav.enabledPanels}
                    current={page}
                    onSelect={select}
                    openPanelOptions={nav.openPanelOptions}
                    setOpenPanelOptions={nav.setOpenPanelOptions}
                    onOpenSettings={openSettings}
                    logo={logoOf(m)}
                    tabIconSrc={tabIconOf(m)}
                    plateTitles={plateTitles}
                />
            )}

            <UnreadGameBanner detail={m.live.unsupportedGame} gameRunning={m.live.isGameRunning} />
            <NoGameBanner
                stream={stream}
                connStatus={m.live.connStatus}
                gameUnread={m.live.unsupportedGame !== null}
                lastPlayed={lastPlayed}
            />
            <PackProblemBanner load={m.packLoad} assetProblems={m.assetProblems} />

            {/* Pack status strip (e.g. MM's 3-day clock), computed by the pack */}
            {strip ? <StatusStrip view={strip} /> : null}
            {/* health and magic belong with the items, not on every page */}
            {vitals.length > 0 && page === 'inventory' ? <VitalsStrip vitals={vitals} /> : null}

            {page === 'settings' ? (
                <SettingsSlot m={m} />
            ) : (
                <CurrentPanel m={m} currentPanel={currentPanel} chrome={chrome} place={place} />
            )}
            <CollectibleSheetSlot m={m} />
            {toast}
        </div>
    );
}
