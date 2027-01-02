import { holdsKey } from '../ai/ai-settings.js';
import { useEffect, useMemo } from 'react';
import {
    variantShuffling,
    type PinCategory,
    type PinRule,
    type SpoilerLevel,
} from '@mabelguide/sdk';

import { REGISTRY_URL } from '../settings/appConfig.js';
import { useCheckNotes } from '../notes/checkNotes.js';
import { useActorNotes } from '../notes/actorNotes.js';
import type { CompletionContext, CompletionRequest } from '../chat/completion.js';
import { runCompletion } from '../chat/completion.js';
import { useCarriedSettings } from './useCarriedSettings.js';
import { usePairingLink } from './usePairingLink.js';
import { useChat } from './useChat.js';
import { useDevicePrefs } from './useDevicePrefs.js';
import { useLiveSession } from './useLiveSession.js';
import { useLocationInfo } from './useLocationInfo.js';
import { usePackData } from './usePackData.js';
import { spotCard, useNudge } from './useMapAssist.js';
import { useMapPins } from './useMapPins.js';
import { useEnemyFocus } from './useEnemyFocus.js';
import { usePanelNav } from './usePanelNav.js';
import { useRegistryData } from './useRegistryData.js';
import { useShellState } from './useShellState.js';
import { useStayAwake } from './useStayAwake.js';
import { useToast } from './useToast.js';
import { useSteamEntryLinks } from './useSteamEntryLinks.js';
import { wayfinding } from '../map/wayfinding.js';
import { nextNamingAnywhereOfModel, withNextGoal } from '../map/nextMark.js';
import { inventoryCountersFor, itemsInDisplayOrder } from '../inventoryCounters.js';
import { buildContextualChatPrompts } from '../ai/chat-chips.js';

import { pickNudgeTarget } from '../chat/nudge.js';
import { categoryOfferedFor } from '../map/pinVisibility.js';

import { useCollectibleEntries } from '../widgets/useCollectibleEntries.js';
import type { Spoilers } from '../widgets/Spoilers.js';
import {
    pinNameOnMapWhenLoaded,
    pinNameWhenLoaded,
    type PinNameBase,
} from '../spoilers/pinSpoilers.js';
import {
    levelFor,
    NO_REVEALS,
    revealsFor,
    wasAsked,
    withReveal,
} from '../spoilers/spoiler-prefs.js';
import { useVisitedAreas } from './useVisitedAreas.js';
import { placeShownOf, type ViewedArea } from './useViewedArea.js';

/* Games without a pack have no pin rules: pins keep their registry-only status. */
const NO_PIN_RULES: readonly PinRule[] = [];
const NO_PIN_CATEGORIES: readonly PinCategory[] = [];

/** The current game's pack (or why it couldn't be loaded) and its pin rules and categories. */
function usePack(gameId: string | null, registrySyncTick: number) {
    const packLoad = usePackData(gameId, registrySyncTick);
    const { pack } = packLoad;
    const pinRules = pack?.catalogue.pinRules ?? NO_PIN_RULES;
    const pinCategories = pack?.catalogue.pinCategories ?? NO_PIN_CATEGORIES;
    return { packLoad, pack, pinRules, pinCategories };
}

/** What the scope reads beside the player's choices and the live game. */
export interface ScopeSources {
    pack: ReturnType<typeof usePack>['pack'];
    manifest: ReturnType<typeof useRegistryData>['manifest'];
    /** the place the Map shows: the ways to it open (MAP-658) */
    shell: { viewedArea: ViewedArea | null };
}

/** The game's spoiler scope and its Reveal (docs/specs/spoilers.md): read by every page, the map
 * and the chat. */
export function useSpoilerScope(
    prefs: ReturnType<typeof useDevicePrefs>,
    live: ReturnType<typeof useLiveSession>,
    { pack, manifest, shell }: ScopeSources,
): Spoilers {
    const { gameId, gameState, playerPlace: here } = live;
    const visited = useVisitedAreas(gameId, here, live.events);
    const { spoilers, updateSpoilers } = prefs;
    /* FIRSTRUN-23: until the spoiler question is answered, Chat and the AI hold to what was found
     * (Settings and the pop-up read levelFor themselves, so the level they pre-select stays) */
    const level: SpoilerLevel = !gameId
        ? spoilers.startLevel
        : wasAsked(spoilers, gameId)
          ? levelFor(spoilers, gameId)
          : 'found';
    const reveals = gameId ? revealsFor(spoilers, gameId) : NO_REVEALS;
    const next = prefs.mapOptions.showNextMark !== false;
    const shown = placeShownOf(shell.viewedArea, { gameId, here });
    const scope = useMemo(
        () =>
            withNextGoal(
                { level, reveals, state: gameState, manifest, visited, here },
                pack,
                next,
                shown,
            ),
        [level, reveals, pack, gameState, manifest, visited, here, next, shown],
    );
    const reveal = (key: string) => {
        if (gameId) updateSpoilers(prev => withReveal(prev, gameId, key));
    };
    return { scope, reveal };
}

/** Session, prefs, navigation, the current pack, its registry data and the player's pins. */
function useCore() {
    const { toastMsg, flashToast } = useToast();
    useSteamEntryLinks(flashToast);
    /* before the prefs: they read what a carry link stored */
    useCarriedSettings(flashToast);
    const pairingLink = usePairingLink(flashToast);
    const prefs = useDevicePrefs();
    const shell = useShellState();
    const live = useLiveSession(() => flashToast("That note wasn't kept"));
    const { gameId, gameState, registrySyncTick } = live;

    const { packLoad, pack, pinRules, pinCategories } = usePack(gameId, registrySyncTick);
    const { mapOptions } = prefs;
    /* Chips, the nudge and the AI honour the map's category toggles: a hidden spoiler is never offered. */
    const categoryShown = useMemo(
        () => categoryOfferedFor({ gameId, mapOptions, pack }),
        [gameId, mapOptions, pack],
    );
    const actorLoad = useActorNotes(gameId, pack?.catalogue.actorNotes?.file, registrySyncTick);
    const nav = usePanelNav(pack, actorLoad.notes !== null, gameState, prefs.tabRules);
    const { setActivePanel } = nav;
    const enemies = useEnemyFocus(
        setActivePanel,
        actorLoad.notes !== null && pack?.catalogue.actorNotes?.reference !== undefined,
    );
    const { stayAwakeOn, stayAwakeHeld, toggleStayAwake } = useStayAwake(nav.enabledPanels);

    const registry = useRegistryData(gameId, REGISTRY_URL, registrySyncTick);
    const { manifest, hintGraph, localAssets, mapsProblem, status: registryStatus } = registry;
    const loc = useLocationInfo(manifest, gameState, pack?.title);
    const locMap = loc.locMeta?.map;
    const pins = useMapPins(live, flashToast, text => holdsKey(prefs.llmSettings, text));
    const spoilers = useSpoilerScope(prefs, live, { pack, manifest, shell });

    const localNotesFile = pack?.catalogue.pinNotes?.file;
    const notesLoad = useCheckNotes(gameId, localNotesFile, registrySyncTick);
    const collectibleLoad = useCollectibleEntries(pack, registrySyncTick);
    /* a checklist sheet belongs to the entries it was opened on: the collectible sets' files */
    const sheetSources = pack?.catalogue.collectibles.map(c => c.localSource?.file).join('\n');
    const { setCollectSheet } = shell;
    useEffect(
        () => setCollectSheet(null),
        [gameId, sheetSources, registrySyncTick, setCollectSheet],
    );
    return {
        prefs,
        shell,
        toastMsg,
        flashToast,
        pairingLink,
        live,
        gameId,
        gameState,
        registrySyncTick,
        pack,
        packLoad,
        pinRules,
        pinCategories,
        categoryShown,
        nav,
        setActivePanel,
        stayAwakeOn,
        stayAwakeHeld,
        toggleStayAwake,
        manifest,
        hintGraph,
        localAssets,
        /* built maps and pin notes that can't be used, for the banner */
        assetProblems: [mapsProblem, notesLoad.problem, actorLoad.problem],
        mapsBuild: registry.mapsBuild,
        mapsOlderBy: registry.mapsOlderBy,
        mapsOlderVersion: registry.mapsOlderVersion,
        registryStatus,
        loc,
        locMap,
        pins,
        localNotesFile,
        checkNotes: notesLoad.notes,
        actorNotes: actorLoad.notes,
        actorNotesProblem: actorLoad.problem,
        ...enemies,
        collectibleLoad,
        setCollectSheet,
        spoilers,
    };
}

/** The completion context, and the chat and nudge that complete through it. */
function useChatAndNudge({
    spoilers,
    prefs,
    live,
    gameId,
    gameState,
    pack,
    pinRules,
    categoryShown,
    nav,
    setActivePanel,
    manifest,
    hintGraph,
    loc,
    locMap,
    pins,
}: ReturnType<typeof useCore>) {
    const completionCtx: CompletionContext = {
        pack,
        packViews: live.packViews,
        manifest,
        hintGraph,
        gameState,
        events: live.events,
        diffRanks: loc.diffRanks,
        objectives: loc.objectives,
        manualDoneForGame: pins.manualDoneForGame,
        customPinsForGame: pins.customPinsForGame,
        chatOptions: prefs.chatOptions,
        llmSettings: prefs.llmSettings,
        aiUsage: prefs.aiUsage,
        onReplyUsage: prefs.addAiUsage,
        now: () => new Date(),
        categoryShown,
        spoilers: spoilers.scope,
    };
    const complete = (req: CompletionRequest) => runCompletion(completionCtx, req);

    const chat = useChat({
        gameId,
        gameIdRef: live.gameIdRef,
        chatOptions: prefs.chatOptions,
        complete,
        broadcastTrail: live.broadcastTrail,
        chatEnabled: nav.enabledPanels.includes('chat'),
        activePanel: nav.activePanel,
        setActivePanel,
    });
    const nudge = useNudge({
        gameState,
        nudgeTarget: () =>
            locMap && gameState
                ? pickNudgeTarget(locMap, loc.activeObjectives, {
                      state: gameState,
                      manualDone: pins.manualDoneForGame,
                      pinRules,
                      pinCategories: pack?.catalogue.pinCategories,
                      shuffled: variantShuffling(gameState, pack?.catalogue) !== 'plain',
                      categoryShown,
                      spoilers: spoilers.scope,
                  })
                : null,
        activeTrail: live.activeTrail,
        broadcastTrail: live.broadcastTrail,
        complete,
        chat,
        showChat: () => setActivePanel('chat'),
    });
    return { complete, chat, nudge };
}

/** Wayfinding and the pin card. */
export function useMapAssistants({
    spoilers,
    prefs,
    flashToast,
    live,
    gameState,
    gameId,
    shell,
    manifest,
    pack,
    pinRules,
    nav,
    setActivePanel,
    hintGraph,
    loc,
    locMap,
    pins,
    checkNotes,
    complete,
    nudge,
}: ReturnType<typeof useCore> & ReturnType<typeof useChatAndNudge>) {
    const nameBase: PinNameBase = {
        scope: spoilers.scope,
        pinRules,
        manualDoneForGame: pins.manualDoneForGame,
        pinCategories: pack?.catalogue.pinCategories,
    };
    const viewed = placeShownOf(shell.viewedArea, { gameId, here: gameState?.locationId });
    const way = wayfinding({
        gameState,
        positionRef: live.positionRef,
        locMap,
        customPinsForLocation: pins.customPinsForLocation,
        /* not loaded: nothing is named (SPOILERS-64, 70) */
        pinName: pinId => pinNameOnMapWhenLoaded(pinId, locMap, gameState, nameBase),
        landmarkName: lm => pinNameWhenLoaded(lm, gameState, nameBase),
        /* Next's step may be in another place than the player's: its title is still its words */
        next: nextNamingAnywhereOfModel({ pack, gameState, spoilers }),
        send: live.send,
        showSpotlight: live.showSpotlight,
        broadcastTrail: live.broadcastTrail,
        mapShown: nav.enabledPanels.includes('map'),
        activePanel: nav.activePanel,
        setActivePanel,
        connectedClients: live.connectedClients,
        flashToast,
        closeNudgeCard: nudge.closeNudgeCard,
    });
    const spot = spotCard({
        spot: {
            gameState,
            hintGraph,
            diffRanks: loc.diffRanks,
            objectives: loc.objectives,
            manualDoneForGame: pins.manualDoneForGame,
            pinRules,
            /* unknown until the pack loads: a category's card cut is unknown too */
            pinCategories: pack ? (pack.catalogue.pinCategories ?? []) : undefined,
            checkNotes,
            /* the place the Map shows, which needn't be the player's (MAP-661) */
            locName: (viewed && manifest?.locations[viewed.locationId]?.name) ?? loc.locMeta?.name,
            activeObjectives: loc.activeObjectives,
            /* hints only: withheld unless the variant is known to be plain */
            shuffled: gameState ? variantShuffling(gameState, pack?.catalogue) !== 'plain' : false,
            spoilers: spoilers.scope,
        },
        locMap,
        customPinsForLocation: pins.customPinsForLocation,
        checkNotes,
        locationTitle: loc.locationTitle,
        pinPlaceTitle: loc.pinPlaceTitle,
        chatOptions: prefs.chatOptions,
        complete,
        broadcastTrail: live.broadcastTrail,
        world: pack?.world,
    });
    return { way, spot };
}

/** Chat, nudge, wayfinding and the pin card, all completing through one context. */
function useAssistants(core: ReturnType<typeof useCore>) {
    const talk = useChatAndNudge(core);
    const map = useMapAssistants({ ...core, ...talk });
    return { ...talk, ...map };
}

/** Values the panels show, derived from the live state. */
function useDerivedViews({
    spoilers,
    prefs,
    shell,
    gameState,
    pack,
    manifest,
    pins,
    categoryShown,
    chat,
}: ReturnType<typeof useCore> & ReturnType<typeof useAssistants>) {
    const inventoryCounters = useMemo(
        () => inventoryCountersFor(pack?.catalogue, gameState),
        [pack, gameState],
    );
    const chatCount = chat.chatTurns.length;
    const { hintTier } = prefs.chatOptions;
    const manualDone = pins.manualDoneForGame;
    const contextualPrompts = useMemo(
        () =>
            buildContextualChatPrompts({
                pack,
                manifest,
                state: gameState,
                chatCount,
                currentTier: hintTier,
                manualDoneForGame: manualDone,
                categoryShown,
                spoilers: spoilers.scope,
            }),
        [pack, manifest, gameState, chatCount, hintTier, manualDone, categoryShown, spoilers.scope],
    );
    const sortedInventoryItems = useMemo(
        () => itemsInDisplayOrder(gameState, prefs.inventoryOptions.equippedFirst),
        [gameState, prefs.inventoryOptions.equippedFirst],
    );

    const openSettings = shell.openSettings;
    return {
        inventoryCounters,
        chatCount,
        hintTier,
        manualDone,
        contextualPrompts,
        sortedInventoryItems,
        openSettings,
    };
}

/**
 * Everything the app shell renders from: device prefs, the live session, the current pack and
 * registry data, chat, nudge, wayfinding and the pin card. The shell only lays these out.
 */
export function useAppModel() {
    const core = useCore();
    const assistants = useAssistants(core);
    const views = useDerivedViews({ ...core, ...assistants });
    const m = { ...core, ...assistants, ...views };
    return {
        prefs: m.prefs,
        shell: m.shell,
        toastMsg: m.toastMsg,
        pairingLink: m.pairingLink,
        live: m.live,
        gameId: m.gameId,
        gameState: m.gameState,
        pack: m.pack,
        packLoad: m.packLoad,
        packViews: m.live.packViews,
        pinRules: m.pinRules,
        pinCategories: m.pinCategories,
        nav: m.nav,
        setActivePanel: m.setActivePanel,
        stayAwakeOn: m.stayAwakeOn,
        stayAwakeHeld: m.stayAwakeHeld,
        toggleStayAwake: m.toggleStayAwake,
        manifest: m.manifest,
        localAssets: m.localAssets,
        assetProblems: m.assetProblems,
        mapsBuild: m.mapsBuild,
        mapsOlderBy: m.mapsOlderBy,
        mapsOlderVersion: m.mapsOlderVersion,
        registryStatus: m.registryStatus,
        loc: m.loc,
        locMap: m.locMap,
        pins: m.pins,
        actorNotes: m.actorNotes,
        actorNotesProblem: m.actorNotesProblem,
        enemyFocus: m.enemyFocus,
        showEnemy: m.showEnemy,
        enemyApplied: m.enemyApplied,
        collectibleLoad: m.collectibleLoad,
        setCollectSheet: m.setCollectSheet,
        chat: m.chat,
        nudge: m.nudge,
        way: m.way,
        spot: m.spot,
        inventoryCounters: m.inventoryCounters,
        hintTier: m.hintTier,
        contextualPrompts: m.contextualPrompts,
        sortedInventoryItems: m.sortedInventoryItems,
        openSettings: m.openSettings,
        spoilers: m.spoilers,
    };
}

export type AppModel = ReturnType<typeof useAppModel>;
