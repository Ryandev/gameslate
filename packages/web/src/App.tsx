import { useAppModel, type AppModel } from './hooks/useAppModel.js';
import { PANEL_ORDER, type PanelId } from './settings/appConfig.js';

import { MapHost } from './map/MapSlot.js';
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
import { CollectibleSheetSlot } from './panels/CollectibleSheetSlot.js';
import { mayChangeOf, usePairing, type PairingApi, type PairingDoor } from './hooks/usePairing.js';
import { useReloadOnStrictPage } from './hooks/useReloadOnStrictPage.js';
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
import { makeActorPictureSrc } from './notes/actorNotes.js';
import { useApplyTheme, useBarColour } from './theme.js';
import { aiAsk } from './chat/canAsk.js';
import { BuildAskedProvider } from './panels/BuildQuestionSlot.js';
import { CardAskProvider } from './panels/ConnectCard.js';
import { NetworkProvider } from './panels/NetworkSwitch.js';
import { ShellBanners } from './banners/ShellBanners.js';
import { UnsupportedVersionScreen, versionToSay } from './banners/UnsupportedVersionScreen.js';
import { consentHoldsGame, consentReadingGame } from './banners/ConsentBanners.js';
import type { SettingsPageId } from './settings/settings-route.js';
import { NoGameSteps } from './banners/NoGameSteps.js';
// prettier-ignore
import { SpoilerQuestionSlot, spoilerQuestionFor } from './spoilers/SpoilerSlots.js';
import { usePopUps } from './shellPopUps.js';
import { useCogNeeds } from './hooks/useCogNeeds.js';
import { PageContexts } from './PageContexts.js';
import { PairingGate } from './panels/PairingGate.js';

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
            enemyFocus={m.enemyFocus}
            onEnemyApplied={m.enemyApplied}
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

/** A game is running that the PC does not read, so the steps to start one are not for it
 * (FIRSTRUN-27): the PC says so by the line under the bar, which is how it tells Never, a blocked
 * game and an unsupported one alike (`unsupportedGame`), or by a plugin's failed read
 * (`readingStopped`). A streaming game has a page and needs neither. */
const gameRunsUnread = (live: AppModel['live']): boolean =>
    live.unsupportedGame !== null || live.readingStopped !== null;

/** The Connect card's Add a device (SETTINGS-790): opens Settings at Share with another device and
 * makes the code there, as its own Add a device does (the same `add`, nothing new sent). */
export const addDeviceIn =
    (openSettings: (page?: SettingsPageId) => void) =>
    (pairing: PairingApi): void => {
        openSettings('share');
        pairing.add();
    };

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
    onAddDevice: () => void;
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
                        <NoGameSteps
                            lastPlayed={lastPlayedOf(m, m.live.stream)}
                            pairing={pairing.view}
                            away={m.live.screensAway}
                            recheck={pairing.recheck}
                            onAddDevice={props.onAddDevice}
                            live={m.live.connStatus === 'live'}
                            asked={consentHoldsGame(m.live.consent)}
                            reading={consentReadingGame(m.live.consent) !== null}
                            running={gameRunsUnread(m.live)}
                        />
                    )
                ) : page === 'settings' ? (
                    <SettingsSlot m={m} titleStrip={chrome.titleStrip} pairing={pairing} />
                ) : isGuidePage(page) ? (
                    <GuideInFront guides={guides} />
                ) : askSpoilersFor && page === 'chat' ? (
                    /* the spoiler question waits while Chat is in front (FIRSTRUN-20), and Chat is
                     * drawn as Settings is, never a blank page under the tab bar */
                    <main className="fm-main">
                        <ChatSlot m={m} chrome={chrome} />
                    </main>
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

/** The app for a device the PC let in; the door swaps it for the unpaired page (PAIRING-72). */
export function PairedApp({ door }: { door?: PairingDoor }) {
    const m = useAppModel();
    /* one read of the network's switch for the whole page (FIRSTRUN-06) */
    return (
        <NetworkProvider told={m.live.networkOn}>
            <CardAskProvider>
                <BuildAskedProvider>
                    <Shell m={m} door={door} />
                </BuildAskedProvider>
            </CardAskProvider>
        </NetworkProvider>
    );
}

/** PAIRING-72: only a device the PC lets in (or the first, which claims) gets the app. */
export const App = () => <PairingGate>{door => <PairedApp door={door} />}</PairingGate>;

function Shell({ m, door }: { m: AppModel; door?: PairingDoor | undefined }) {
    const { toastMsg, nav, setActivePanel, loc, openSettings, shell } = m;
    const addDevice = addDeviceIn(openSettings);
    /* PAIRING-59: the first load of any page claims, so this is the shell's, not Settings' */
    const pairing = usePairing(
        m.live.connStatus,
        m.pairingLink.paired,
        shell.showGlobalSettings,
        door,
    );
    useReloadOnStrictPage(pairing.view?.asker);
    const stream = m.live.stream;
    /* SHELL-23: the game's theme and tabs only while a game streams */
    const live = stream === 'streaming';
    useApplyTheme(themeShown(m, live));
    useBarColour(themeShown(m, live));
    const toast = toastMsg && <div className="floating-toast">{toastMsg}</div>;
    const guides = useGuideTabs(m.gameId, m.live.guidesTick);
    const mayChange = mayChangeOf(pairing.view) === true;
    const cog = useCogNeeds(m.live.connStatus === 'live', mayChange, m.live.consent);
    const { currentPanel, page } = pageShown({
        enabled: nav.enabledPanels,
        active: nav.activePanel,
        settingsOpen: shell.showGlobalSettings,
        guide: guides.open,
        live,
    });
    const chrome: PanelChromeProps = {
        openPanelOptions: nav.openPanelOptions,
        setOpenPanelOptions: nav.setOpenPanelOptions,
        titleStrip: <TitleStrip m={m} page={page} live={live} />,
    };
    const select = (next: Page) => {
        if (next === 'settings') return openSettings();
        shell.setShowGlobalSettings(false);
        guides.openGuide(isGuidePage(next) ? guideIdOf(next) : null);
        if (!isGuidePage(next)) setActivePanel(next);
    };
    const known = pairing.view !== undefined;
    const pops = usePopUps(m, { live, adding: guides.adding, page, mayChange, known });
    const lastPlayed = lastPlayedOf(m, stream);

    return (
        <div className="fm-shell is-tabbed-shell">
            <TopBar
                enabledPanels={live ? nav.enabledPanels : PANEL_ORDER}
                current={page}
                tabsDisabled={!live}
                onSelect={select}
                onOpenSettings={openSettings}
                needsCount={cog.count}
                busy={cog.busy}
                said={cog.said}
                logo={logoOf(m, live)}
                tabIconSrc={tabIconOf(m, live)}
                titles={tabTitlesOf(m, live)}
                guides={guides.guides}
                onAddGuide={() => guides.setAdding(true)}
            />

            <ShellBanners
                m={m}
                stream={stream}
                lastPlayed={lastPlayed}
                mayChange={mayChange}
                pairing={pairing.view}
                recheck={pairing.recheck}
                onAddDevice={() => addDevice(pairing)}
                hold={pops.hold}
                readAway={pops.readAway}
                onReadAway={pops.onReadAway}
            />

            <PageBody
                m={m}
                pairing={pairing}
                onAddDevice={() => addDevice(pairing)}
                page={page}
                currentPanel={currentPanel}
                chrome={chrome}
                place={{ title: loc.placeTitle }}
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
            {live && pops.spoilerAsked && <SpoilerQuestionSlot m={m} />}
        </div>
    );
}
