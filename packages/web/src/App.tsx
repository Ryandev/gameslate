import { useEffect } from 'react';
import type { UnsupportedVersion } from '@mabelguide/sdk';
import { useAppModel, type AppModel } from './hooks/useAppModel.js';
import { PANEL_ORDER, type PanelId } from './settings/appConfig.js';

import { logoOf, themeShown, tabTitlesOf, tabIconOf, type Place } from './app-props.js';
import { CollectibleSheetSlot } from './panels/CollectibleSheetSlot.js';
import { mayChangeOf, usePairing, type PairingApi, type PairingDoor } from './hooks/usePairing.js';
import { useReloadOnStrictPage } from './hooks/useReloadOnStrictPage.js';
import { ChatSlot, PanelInFront } from './panels/PanelInFront.js';
import { MayChange } from './panels/PluginFiles.js';
import { SettingsSlot } from './panels/SettingsSlot.js';
import { PAGES_WITH_OPTIONS, PageTitleStrip, type PanelChromeProps } from './panels/PanelChrome.js';
import { TAB_LABEL, TopBar, pageTitle, type Page } from './panels/ShellChrome.js';
import { GuideAddSlot, GuideInFront } from './guides/GuideSlots.js';
import { useGuideTabs, type GuideTabs } from './guides/useGuideTabs.js';
import { guideIdOf, guidePageOf, isGuidePage } from './guides/guides.js';
import { StatusStrip } from './widgets/StatusStrip.js';
import { useApplyTheme, useBarColour } from './theme.js';
import { BuildAskedProvider } from './panels/BuildQuestionSlot.js';
import { CardAskProvider } from './panels/ConnectCard.js';
import { AddDeviceContext, addDeviceIn } from './panels/ConnectThen.js';
import { NetworkProvider } from './panels/NetworkSwitch.js';
import { SetupAskProvider } from './banners/SetupAsk.js';
import { ShellBanners } from './banners/ShellBanners.js';
import { UnsupportedVersionScreen, versionToSay } from './banners/UnsupportedVersionScreen.js';
import { consentHoldsGame, consentReadingGame } from './banners/ConsentBanners.js';
import { GameNotRead } from './banners/GameNotRead.js';
import type { StoppedReading } from './banners/stopped-words.js';
import { NoGameSteps, gameRunsUnread } from './banners/NoGameSteps.js';
import { SpoilerQuestionSlot, spoilerQuestionFor } from './spoilers/SpoilerSlots.js';
import { usePopUps } from './shellPopUps.js';
import { useCogNeeds } from './hooks/useCogNeeds.js';
import { PageContexts } from './PageContexts.js';
import { PairingGate } from './panels/PairingGate.js';

/** PAIRING-72: only a device the PC lets in (or the first, which claims) gets the app. */
export const App = () => <PairingGate>{door => <PairedApp door={door} />}</PairingGate>;

/** The app for a device the PC let in; the door swaps it for the unpaired page (PAIRING-72). */
export function PairedApp({ door }: { door?: PairingDoor }) {
    const app = useAppModel();
    /* one read of the network's switch for the whole page (FIRSTRUN-06) */
    return (
        <NetworkProvider told={app.live.networkOn}>
            <CardAskProvider>
                <BuildAskedProvider>
                    <SetupAskProvider notice={app.live.unsupportedGame}>
                        <Shell app={app} door={door} />
                    </SetupAskProvider>
                </BuildAskedProvider>
            </CardAskProvider>
        </NetworkProvider>
    );
}

/** Everything on screen: the bar of tabs, the banners, the page in front and the pop-ups. */
function Shell({ app, door }: { app: AppModel; door?: PairingDoor | undefined }) {
    const { toastMsg, nav, setActivePanel, loc, openSettings, shell } = app;
    /* PAIRING-59: the first load of any page claims, so this is the shell's, not Settings' */
    const pairing = usePairing(
        app.live.connStatus,
        app.pairingLink.paired,
        shell.showGlobalSettings,
        door,
    );
    useReloadOnStrictPage(pairing.view?.asker);
    const stream = app.live.stream;
    /* SHELL-23: the game's theme and tabs only while a game streams */
    const gameLive = stream === 'streaming';
    useApplyTheme(themeShown(app, gameLive));
    useBarColour(themeShown(app, gameLive));
    const guides = useGuideTabs(app.gameId, app.live.guidesTick, app.chat.inputDraft);
    /* a guide asked for (added, or come back to) is in front of Settings too (GUIDES-20) */
    const { setShowGlobalSettings } = shell;
    useEffect(() => {
        if (guides.openId) setShowGlobalSettings(false);
    }, [guides.openId, setShowGlobalSettings]);
    const mayChange = mayChangeOf(pairing.view) === true;
    const cog = useCogNeeds(app.live.connStatus === 'live', mayChange, app.live.consent);
    const page = pageInFront({
        gameLive,
        settingsOpen: shell.showGlobalSettings,
        guide: guides.open,
        enabledPanels: nav.enabledPanels,
        activePanel: nav.activePanel,
    });
    const chrome: PanelChromeProps = {
        openPanelOptions: nav.openPanelOptions,
        setOpenPanelOptions: nav.setOpenPanelOptions,
        titleStrip: <TitleStrip app={app} page={page} gameLive={gameLive} />,
    };
    const select = (next: Page) => {
        if (next === 'settings') return openSettings();
        shell.setShowGlobalSettings(false);
        guides.openGuide(isGuidePage(next) ? guideIdOf(next) : null);
        if (!isGuidePage(next)) setActivePanel(next);
    };
    const popUps = usePopUps(app, {
        live: gameLive,
        adding: guides.adding,
        page,
        mayChange,
        known: pairing.view !== undefined,
    });

    return (
        <AddDeviceContext.Provider value={addDeviceIn(openSettings, pairing.add)}>
            <div className="fm-shell is-tabbed-shell">
                <TopBar
                    enabledPanels={gameLive ? nav.enabledPanels : PANEL_ORDER}
                    current={page}
                    tabsDisabled={!gameLive}
                    onSelect={select}
                    onOpenSettings={openSettings}
                    needsCount={cog.count}
                    busy={cog.busy}
                    said={cog.said}
                    logo={logoOf(app, gameLive)}
                    tabIconSrc={tabIconOf(app, gameLive)}
                    titles={tabTitlesOf(app, gameLive)}
                    guides={guides.guides}
                    onAddGuide={() => guides.setAdding(true)}
                />
                <ShellBanners
                    m={app}
                    stream={stream}
                    mayChange={mayChange}
                    pairing={pairing.view}
                    recheck={pairing.recheck}
                    hold={popUps.hold}
                    readAway={popUps.readAway}
                    onReadAway={popUps.onReadAway}
                />
                <PageBody
                    app={app}
                    pairing={pairing}
                    page={page}
                    chrome={chrome}
                    place={{ title: loc.placeTitle }}
                    guides={guides}
                    gameLive={gameLive}
                    onSelect={select}
                />
                {gameLive && (
                    <GuideAddSlot
                        guides={guides}
                        gameTitle={app.manifest?.title ?? app.pack?.title ?? 'this game'}
                    />
                )}
                {toastMsg && <div className="floating-toast">{toastMsg}</div>}
                {gameLive && popUps.spoilerAsked && <SpoilerQuestionSlot m={app} />}
            </div>
        </AddDeviceContext.Provider>
    );
}

/** The page in front, or null: no game is live and Settings is shut. */
function pageInFront(now: {
    gameLive: boolean;
    settingsOpen: boolean;
    guide: { id: string } | null;
    enabledPanels: readonly PanelId[];
    activePanel: PanelId;
}): Page | null {
    /* SHELL-23: with no game live no page of a game is in front */
    if (!now.gameLive) return now.settingsOpen ? 'settings' : null;
    /* with every panel hidden, Settings is the one page left, where they're turned back on */
    const firstPanel = now.enabledPanels[0];
    if (now.settingsOpen || firstPanel === undefined) return 'settings';
    if (now.guide) return guidePageOf(now.guide.id);
    return now.enabledPanels.includes(now.activePanel) ? now.activePanel : firstPanel;
}

/* SHELL-08: every page but the Map opens with its title, and its options there, first in the
 * page's own scrolling column; a guide's page has its own bar instead (GUIDES-11) */
function TitleStrip(props: { app: AppModel; page: Page | null; gameLive: boolean }) {
    const { app, page, gameLive } = props;
    const { nav } = app;
    if (page === null || page === 'map' || isGuidePage(page)) return null;
    /* SHELL-14: a pack's status strip (MM's clock) is drawn on Items alone, under its title, never
     * pinned under the bar (the maintainer, 2026-12-10) */
    const strip = app.packViews?.statusStrip ?? null;
    const hasOptions = page !== 'settings' && PAGES_WITH_OPTIONS.has(page);
    return (
        <>
            <PageTitleStrip
                openPanelOptions={nav.openPanelOptions}
                setOpenPanelOptions={nav.setOpenPanelOptions}
                title={pageTitle(page, tabTitlesOf(app, gameLive))}
                optionsFor={hasOptions ? { id: page, label: TAB_LABEL[page] } : null}
            />
            {strip && page === 'inventory' && <StatusStrip view={strip} />}
        </>
    );
}

interface PageBodyProps {
    app: AppModel;
    pairing: PairingApi;
    page: Page | null;
    chrome: PanelChromeProps;
    place: Place;
    guides: GuideTabs;
    gameLive: boolean;
    onSelect: (page: Page) => void;
}

/** The page under the bar, every part of it reading the game's spoiler level (SPOILERS-05). */
function PageBody(props: PageBodyProps) {
    const { app, pairing, gameLive } = props;
    return (
        <PageContexts m={app}>
            {/* PAIRING-17, MAP-82: a page that may not change plugins is offered no button the PC would refuse */}
            <MayChange.Provider value={mayChangeOf(pairing.view) === true}>
                <Screen {...props} />
                {/* SHELL-23: a sheet belongs to a live game, never over Settings with none */}
                {gameLive && <CollectibleSheetSlot m={app} />}
            </MayChange.Provider>
        </PageContexts>
    );
}

type ScreenShown =
    | { kind: 'unsupported-version'; version: UnsupportedVersion }
    | { kind: 'not-read-yet'; stopped: StoppedReading }
    | { kind: 'no-game' }
    | { kind: 'settings' }
    | { kind: 'guide' }
    | { kind: 'chat-before-spoiler-answer' }
    | { kind: 'blank-before-spoiler-answer' }
    | { kind: 'panel'; panel: PanelId };

/** What is drawn for the page in front: the page itself, or what stands in its place. */
export function screenFor(now: {
    page: Page | null;
    unsupportedVersion: UnsupportedVersion | null;
    readingStopped: StoppedReading | null;
    /** the game was opened here for the first time, and its spoiler level isn't chosen yet */
    spoilerAnswerDue: boolean;
}): ScreenShown {
    const { page, unsupportedVersion, readingStopped, spoilerAnswerDue } = now;
    if (page === null) {
        if (unsupportedVersion) return { kind: 'unsupported-version', version: unsupportedVersion };
        if (readingStopped) return { kind: 'not-read-yet', stopped: readingStopped };
        return { kind: 'no-game' };
    }
    if (page === 'settings') return { kind: 'settings' };
    if (isGuidePage(page)) return { kind: 'guide' };
    if (spoilerAnswerDue) {
        return page === 'chat'
            ? { kind: 'chat-before-spoiler-answer' }
            : { kind: 'blank-before-spoiler-answer' };
    }
    return { kind: 'panel', panel: page };
}

function Screen({ app, pairing, page, chrome, place, guides, onSelect }: PageBodyProps) {
    const { live, openSettings } = app;
    const screen = screenFor({
        page,
        unsupportedVersion: versionToSay(live),
        readingStopped: live.readingStopped,
        spoilerAnswerDue: spoilerQuestionFor(app) !== null,
    });
    switch (screen.kind) {
        case 'unsupported-version':
            /* SHELL-32, 33: a known game in an unchecked version is said in place of the empty Map */
            return (
                <UnsupportedVersionScreen version={screen.version} onOpenSettings={openSettings} />
            );
        case 'not-read-yet':
            return <GameNotRead stopped={screen.stopped} onDetails={app.shell.openProblem} />;
        case 'no-game':
            /* SHELL-23: the banners above say that no game is live; nothing of a game is below */
            return (
                <NoGameSteps
                    pairing={pairing.view}
                    away={live.screensAway}
                    recheck={pairing.recheck}
                    live={live.connStatus === 'live'}
                    asked={consentHoldsGame(live.consent)}
                    reading={consentReadingGame(live.consent) !== null}
                    running={gameRunsUnread(live)}
                />
            );
        case 'settings':
            return (
                <SettingsSlot
                    m={app}
                    titleStrip={chrome.titleStrip}
                    pairing={pairing}
                    onStartChat={() => onSelect('chat')}
                />
            );
        case 'guide':
            return <GuideInFront guides={guides} answerArriving={app.chat.streaming} />;
        case 'chat-before-spoiler-answer':
            /* FIRSTRUN-20: the spoiler question waits while Chat is in front, so Chat is drawn */
            return (
                <main className="fm-main">
                    <ChatSlot app={app} chrome={chrome} />
                </main>
            );
        case 'blank-before-spoiler-answer':
            /* SPOILERS-03: nothing of the game is drawn behind the pop-up that asks its level */
            return <main className="fm-main" />;
        case 'panel':
            return <PanelInFront app={app} panel={screen.panel} chrome={chrome} place={place} />;
    }
}
