import { useAppModel, type AppModel } from './hooks/useAppModel.js';
import { PANEL_ORDER, type PanelId } from './settings/appConfig.js';

import { MapHost } from './map/MapSlot.js';
import { showCellsOnMap } from './map/map-cell-lists.js';
import { collectiblePinOnMap } from './chat/nudge.js';
import {
    contextNotInStrip,
    guideFor,
    lastPlayedOf,
    logoOf,
    themeShown,
    tabTitlesOf,
    tabIconOf,
    type Place,
} from './app-props.js';
import { ChatPanel } from './panels/ChatPanel.js';
import { CollectiblesSheet } from './panels/CollectiblesSheet.js';
import { mayChangeOf, usePairing, type PairingApi } from './hooks/usePairing.js';
import { MayChange } from './panels/PluginFiles.js';
import { SettingsSlot } from './panels/SettingsSlot.js';
import { InventoryPanel } from './panels/InventoryPanel.js';
import { MissionsPanel } from './panels/MissionsPanel.js';
import { PAGES_WITH_OPTIONS, PageTitleStrip, type PanelChromeProps } from './panels/PanelChrome.js';
import { ReferencePanel } from './panels/ReferencePanel.js';
import { rebuildNoticeFor } from './panels/RebuildNotice.js';
import { TAB_LABEL, TopBar, pageTitle, type Page } from './panels/ShellChrome.js';
import { GuideAddSlot, GuideInFront } from './guides/GuideSlots.js';
import { useGuideTabs, type GuideTabs } from './guides/useGuideTabs.js';
import { guideIdOf, guidePageOf, isGuidePage } from './guides/guides.js';
import { StatusStrip } from './widgets/StatusStrip.js';
import { loadedChecklistSets } from './widgets/useCollectibleEntries.js';
import { vitalsFor } from './vitals.js';
import { makeIconUrl } from './widgets/common.js';
import { makeActorPictureSrc } from './notes/actorNotes.js';
import { useApplyTheme, useBarColour } from './theme.js';
import { HostSwitchToast } from './banners/HostSwitchToast.js';
import { aiAsk } from './chat/canAsk.js';
import { ShellBanners } from './banners/ShellBanners.js';
import { UnsupportedVersionScreen, versionToSay } from './banners/UnsupportedVersionScreen.js';
import { NoGameSteps } from './banners/NoGameSteps.js';
// prettier-ignore
import { SpoilerQuestionSlot, spoilerQuestionFor } from './spoilers/SpoilerSlots.js';
import { useHostSwitch } from './hooks/useHostSwitch.js';
import { PageContexts } from './PageContexts.js';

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
            rebuildNotice={rebuildNoticeFor(m)}
            pack={pack}
            packLoading={m.packLoad.loading}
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
            packLoading={m.packLoad.loading}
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
            rebuildNotice={rebuildNoticeFor(m)}
            pack={pack}
            packLoading={m.packLoad.loading}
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
            aiReady={aiAsk(prefs.llmSettings).setUp}
            aiNeedsLimit={aiAsk(prefs.llmSettings).needsLimit}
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
            <MapHost m={m} place={place} shown={currentPanel === 'map'} />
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

/** The panel in front and the page shown (none while no game is live): with every panel hidden, Settings is the one page
 * left, where they're turned back on. */
function pageShown(p: {
    enabled: readonly PanelId[];
    active: PanelId;
    settingsOpen: boolean;
    guide: { id: string } | null;
    live: boolean;
}): { currentPanel: PanelId; page: Page | null } {
    const { enabled, active, settingsOpen, guide, live } = p;
    /* SHELL-23: with no game live no page of the game is in front: Settings, or the message alone */
    if (!live) return { currentPanel: active, page: settingsOpen ? 'settings' : null };
    const currentPanel: PanelId = enabled.includes(active) ? active : (enabled[0] ?? 'map');
    const inFront: Page = guide ? guidePageOf(guide.id) : currentPanel;
    const page: Page = settingsOpen || enabled.length === 0 ? 'settings' : inFront;
    return { currentPanel, page };
}

/** The page under the bar, every part of it reading the game's spoiler level (SPOILERS-05);
 * while a game opened here for the first time asks for its level, no page of it is drawn behind
 * the pop-up (SPOILERS-03). */
function PageBody(props: {
    m: AppModel;
    pairing: PairingApi;
    page: Page | null;
    currentPanel: PanelId;
    chrome: PanelChromeProps;
    place: Place;
    guides: GuideTabs;
    live: boolean;
}) {
    const { m, pairing, page, chrome, guides, live } = props;
    const askSpoilersFor = spoilerQuestionFor(m);
    const unsupportedVersion = versionToSay(m.live);
    return (
        <PageContexts m={m}>
            {/* PAIRING-17, MAP-82: a page that may not change plugins is offered no button the PC would refuse */}
            <MayChange.Provider value={mayChangeOf(pairing.view) === true}>
                {page === null ? (
                    /* SHELL-32, 33: a known game in an unchecked version is said here, in place of
                     * the empty Map; otherwise, SHELL-23: no game live: the banners above say it,
                     * and nothing of the game is below */
                    unsupportedVersion ? (
                        <UnsupportedVersionScreen
                            version={unsupportedVersion}
                            onOpenSettings={m.openSettings}
                        />
                    ) : (
                        <NoGameSteps lastPlayed={lastPlayedOf(m, m.live.stream)} />
                    )
                ) : page === 'settings' ? (
                    <SettingsSlot m={m} titleStrip={chrome.titleStrip} pairing={pairing} />
                ) : isGuidePage(page) ? (
                    <GuideInFront guides={guides} />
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
                {/* SHELL-23: a sheet belongs to a live game, never over Settings with none */}
                {live && <CollectibleSheetSlot m={m} />}
            </MayChange.Provider>
        </PageContexts>
    );
}

/* SHELL-08: every page but the Map opens with its title, and its options there, first in the
 * page's own scrolling column; a guide's page has its own bar instead (GUIDES-11) */
function TitleStrip({ m, page, live }: { m: AppModel; page: Page | null; live: boolean }) {
    const { nav } = m;
    if (page === null || page === 'map' || isGuidePage(page)) return null;
    /* SHELL-14: a pack's status strip (MM's clock) is drawn on Items alone, under its title, never
     * pinned under the bar (the maintainer, 2026-12-10) */
    const strip = m.packViews?.statusStrip ?? null;
    return (
        <>
            <PageTitleStrip
                openPanelOptions={nav.openPanelOptions}
                setOpenPanelOptions={nav.setOpenPanelOptions}
                title={pageTitle(page, tabTitlesOf(m, live))}
                optionsFor={
                    page !== 'settings' && PAGES_WITH_OPTIONS.has(page)
                        ? { id: page, label: TAB_LABEL[page] }
                        : null
                }
            />
            {strip && page === 'inventory' ? <StatusStrip view={strip} /> : null}
        </>
    );
}

export function App() {
    const m = useAppModel();
    const { toastMsg, nav, setActivePanel, loc, openSettings, shell } = m;
    const hostSwitch = useHostSwitch();
    /* PAIRING-59: the first load of any page claims, so this is the shell's, not Settings' */
    const pairing = usePairing(m.live.connStatus, m.pairingLink.paired, shell.showGlobalSettings);
    const stream = m.live.stream;
    /* SHELL-23: the game's theme and tabs only while a game streams */
    const live = stream === 'streaming';
    useApplyTheme(themeShown(m, live));
    useBarColour(themeShown(m, live));
    const toast = toastMsg && <div className="floating-toast">{toastMsg}</div>;

    const guides = useGuideTabs(m.gameId, m.live.guidesTick);
    const { currentPanel, page } = pageShown({
        enabled: nav.enabledPanels,
        active: nav.activePanel,
        settingsOpen: shell.showGlobalSettings,
        guide: guides.open,
        live,
    });
    const titleStrip = <TitleStrip m={m} page={page} live={live} />;
    const chrome: PanelChromeProps = {
        openPanelOptions: nav.openPanelOptions,
        setOpenPanelOptions: nav.setOpenPanelOptions,
        titleStrip,
    };
    const select = (next: Page) => {
        if (next === 'settings') return openSettings();
        shell.setShowGlobalSettings(false);
        guides.openGuide(isGuidePage(next) ? guideIdOf(next) : null);
        if (!isGuidePage(next)) setActivePanel(next);
    };
    const lastPlayed = lastPlayedOf(m, stream);
    const place: Place = { title: loc.placeTitle };

    return (
        <div className="fm-shell is-tabbed-shell">
            <TopBar
                enabledPanels={live ? nav.enabledPanels : PANEL_ORDER}
                current={page}
                tabsDisabled={!live}
                onSelect={select}
                onOpenSettings={openSettings}
                logo={logoOf(m, live)}
                tabIconSrc={tabIconOf(m, live)}
                titles={tabTitlesOf(m, live)}
                guides={guides.guides}
                onAddGuide={() => guides.setAdding(true)}
            />

            <HostSwitchToast
                state={hostSwitch.state}
                popUpOpen={(live && spoilerQuestionFor(m) !== null) || (live && guides.adding)}
                onCheck={() => void hostSwitch.check()}
                onDismiss={hostSwitch.dismiss}
            />
            <ShellBanners
                m={m}
                stream={stream}
                lastPlayed={lastPlayed}
                mayChange={mayChangeOf(pairing.view) === true}
            />

            <PageBody
                m={m}
                pairing={pairing}
                page={page}
                currentPanel={currentPanel}
                chrome={chrome}
                place={place}
                guides={guides}
                live={live}
            />
            {live && (
                <GuideAddSlot
                    guides={guides}
                    gameTitle={m.manifest?.title ?? m.pack?.title ?? 'this game'}
                />
            )}
            {toast}
            {live && <SpoilerQuestionSlot m={m} />}
        </div>
    );
}
