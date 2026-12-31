import { AskOnly } from '../chat/canAsk.js';
import { useEffect, useRef, type ComponentType } from 'react';
import {
    isGuidePage,
    guideLetter,
    guideHost,
    guideIconSrc,
    guidePageOf,
    type Guide,
    type GuidePage,
} from '../guides/guides.js';
import type { GamePhase, JobStatus, ServedPackData } from '@mabelguide/sdk';
import { PRODUCT_NAME } from '../brand.js';
import type { PanelId } from '../settings/appConfig.js';
import {
    IconBook,
    IconChat,
    IconCog,
    IconCompass,
    IconMap,
    IconMissions,
    IconPack,
} from '../icons.js';
import type { NudgeCardState } from '../map/map-types.js';
import type { RegistryStatus } from '../hooks/useRegistryData.js';
import type { Extraction } from '../session/registryData.js';
import type { Busy } from '../settings/busy.js';
import { cogName } from '../settings/busy.js';
import type { BusySaid } from '../hooks/useBusy.js';

/* The shell around the panels: tab bar, the all-hidden screen and the map's no-floorplan card. */

const TAB_ICON: Record<PanelId, ComponentType> = {
    map: IconMap,
    inventory: IconPack,
    missions: IconMissions,
    reference: IconBook,
    chat: IconChat,
};
export const TAB_LABEL: Record<PanelId, string> = {
    map: 'Map',
    inventory: 'Inventory',
    missions: 'Missions',
    reference: 'Ref',
    chat: 'Chat',
};

/** A page's name in its title strip: the theme's words for it, else the app's. */
export function pageTitle(page: Page, titles: Partial<Record<PanelId, string>>): string {
    if (page === 'settings') return `${PRODUCT_NAME} settings`;
    return isGuidePage(page) ? 'Guide' : (titles[page] ?? TAB_LABEL[page]);
}

/** What the app shows: a panel, or Settings (the bar's cog). */
export type Page = PanelId | 'settings' | GuidePage;

interface TopBarProps {
    enabledPanels: readonly PanelId[];
    /** the page in front; none while no game is live and Settings is shut (SHELL-23) */
    current: Page | null;
    /** no game is live: every tab but Settings shows disabled, readable and out of reach (SHELL-24) */
    tabsDisabled: boolean;
    onSelect: (page: Page) => void;
    onOpenSettings: () => void;
    /** how many items Settings' "Needs you" lists now: the number on the cog, none when 0 (SETTINGS-200) */
    needsCount: number;
    /** what Mabel is busy with: a bar inside the cog's button (NOTICE-01) */
    busy?: Busy | null;
    /** what a screen reader is told of the start and the end of a job (NOTICE-10) */
    said?: BusySaid;
    /** the game's logo (its pack's theme, extracted from the player's files) */
    logo: { src: string; alt: string } | null;
    /** the game's own icon for a tab, where its theme names one the player's assets have */
    tabIconSrc: (panel: PanelId) => string | null;
    /** the theme's names for the panels, in our own words; a panel without one keeps the app's */
    titles: Partial<Record<PanelId, string>>;
    /** the game's guides: a tab each after the panels (GUIDES-11), and the "+" after them */
    guides: readonly Guide[];
    onAddGuide: () => void;
}

/** A disabled tab is `aria-disabled`, out of the tab order and with no handler (SHELL-24): unlike
 * the `disabled` attribute it stays in the accessibility tree, named and readable. */
function disabledProps(disabled: boolean, onClick: () => void) {
    return disabled ? { 'aria-disabled': true, tabIndex: -1 } : { onClick };
}

/** A guide's tab: the site's icon the PC kept, else the name's first letter on a tile. */
function GuideTab(props: {
    guide: Guide;
    current: Page | null;
    disabled: boolean;
    onSelect: (page: Page) => void;
}) {
    const { guide } = props;
    const page = guidePageOf(guide.id);
    const src = guideIconSrc(guide);
    return (
        <button
            type="button"
            className={`fm-tab fm-guide-tab ${props.current === page ? 'active' : ''}`}
            data-panel-tab={page}
            aria-label={guide.name || guideHost(guide.url)}
            aria-current={props.current === page ? 'page' : undefined}
            {...disabledProps(props.disabled, () => props.onSelect(page))}
        >
            {src ? (
                <img className="fm-guide-icon" src={src} alt="" />
            ) : (
                <span className="fm-guide-letter" aria-hidden="true">
                    {guideLetter(guide.name, guide.url)}
                </span>
            )}
        </button>
    );
}

/** A tab's icon: the game's own where its theme names one the player's assets have, else the
 * app's (no theme, or the art not built yet). */
function TabIcon(props: { panel: PanelId; gameIconSrc: string | null }) {
    if (props.gameIconSrc) return <img className="fm-tab-icon" src={props.gameIconSrc} alt="" />;
    const Icon = TAB_ICON[props.panel];
    return <Icon />;
}

/** The job's bar, along the bottom of the cog's button: as full as the job is done, or a short piece
 * sliding while the parts are not counted yet (NOTICE-01, 04). It says nothing itself: the row at
 * the top of Settings is the progress bar a screen reader meets (NOTICE-10). */
function CogBar({ busy }: { busy: Busy | null }) {
    if (!busy) return null;
    const unknown = busy.fraction === null;
    /* no count until the parts are listed: the demo's check reads any count as the map built
     * (DEMO-37), and the old toast showed none at 0 parts either (MAP-53) */
    const counted = unknown
        ? {}
        : {
              'data-testid': 'map-build-progress',
              'data-done': busy.job.done,
              'data-total': busy.job.total,
          };
    return (
        <span
            className={`fm-cog-bar${unknown ? ' is-unknown' : ''}`}
            aria-hidden="true"
            {...counted}
        >
            <span
                style={
                    unknown ? undefined : { width: `${Math.round((busy.fraction ?? 0) * 100)}%` }
                }
            />
        </span>
    );
}

/**
 * The bar, one layout for every game: its logo on the left, the panels' tabs centred, the
 * settings cog on the right. A tab is its icon alone (SHELL-03), named to a screen reader; the
 * page's name is in its title strip, and its options there too (SHELL-08).
 */
export function TopBar(props: TopBarProps) {
    const { current } = props;
    const tabs = useRef<HTMLElement>(null);
    /* the tab in front stays in view when the row scrolls (jsdom has no scrollIntoView) */
    useEffect(() => {
        tabs.current
            ?.querySelector('[aria-current="page"]')
            ?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
    }, [current]);
    return (
        <header className="fm-topbar">
            <div className="fm-topbar-logo">
                {props.logo && (
                    <img className="fm-logo" src={props.logo.src} alt={props.logo.alt} />
                )}
            </div>
            <nav ref={tabs} className="fm-panel-tabs" aria-label="Active Panel">
                {props.enabledPanels.map(pid => {
                    const name = pageTitle(pid, props.titles);
                    return (
                        <button
                            key={pid}
                            type="button"
                            className={`fm-tab ${current === pid ? 'active' : ''}`}
                            data-panel-tab={pid}
                            aria-label={name}
                            aria-current={current === pid ? 'page' : undefined}
                            {...disabledProps(props.tabsDisabled, () => props.onSelect(pid))}
                        >
                            <TabIcon panel={pid} gameIconSrc={props.tabIconSrc(pid)} />
                        </button>
                    );
                })}
                {props.guides.map(g => (
                    <GuideTab
                        key={g.id}
                        guide={g}
                        current={current}
                        disabled={props.tabsDisabled}
                        onSelect={props.onSelect}
                    />
                ))}
            </nav>
            <div className="fm-topbar-end">
                <button
                    type="button"
                    className="fm-guide-add"
                    data-add-guide
                    aria-label="Add a guide"
                    {...disabledProps(props.tabsDisabled, props.onAddGuide)}
                >
                    +
                </button>
                <button
                    type="button"
                    className={`tool-btn icon-only fm-topbar-cog ${current === 'settings' ? 'active' : ''}${props.busy ? ' is-busy' : ''}`}
                    data-panel-tab="settings"
                    aria-label={cogName(Boolean(props.busy), props.needsCount)}
                    aria-current={current === 'settings' ? 'page' : undefined}
                    onClick={() => props.onOpenSettings()}
                >
                    <IconCog />
                    <CogBar busy={props.busy ?? null} />
                    {props.needsCount > 0 && (
                        <span className="fm-cog-badge" aria-hidden="true">
                            {props.needsCount > 9 ? '9+' : props.needsCount}
                        </span>
                    )}
                </button>
                <span className="visually-hidden" role="status">
                    {props.said ?? ''}
                </span>
            </div>
        </header>
    );
}

interface MapPlaceholderProps {
    locationTitle: string;
    /** the location's display name or id, when a game is running */
    locationLabel: string | undefined;
    hasGame: boolean;
    /** the game's phase, when a game is running: on its title screen, in its menus, in a scene or loading
     * there is no place to map yet (MAP-35, MAP-576) */
    phase: GamePhase | undefined;
    /** whether this game's map data has loaded yet */
    mapStatus: RegistryStatus;
    /** whether this game's maps are built on the PC from the player's files, and if so whether
     * any have been */
    mapBuild: MapBuild;
    /** the PC's build of this game's maps, running or failed (MAP-45), or null */
    mapsJob: JobStatus | null;
    nudgeCard: NudgeCardState | null;
    onNudge: (tier: 1 | 2) => void;
    /** where the player builds the maps from this page (FIRSTRUN-25): the Map's own button just
     * below, nothing on a screen that may not change plugins, or nothing yet */
    buildButton?: 'below' | 'elsewhere' | 'none';
}

export type MapBuild = 'not-offered' | 'not-built' | 'built' | 'unknown';

/** What the map panel says about building maps, given the game's pack (undefined: none, or not
 * loaded) and whether an extraction has run. */
export function mapBuildFor(
    pack: Pick<ServedPackData, 'buildsAssets'> | undefined,
    extraction: Extraction,
): MapBuild {
    if (!pack) return 'unknown';
    if (!pack.buildsAssets) return 'not-offered';
    return extraction;
}

/* FIRSTRUN-25: points only at a button that is on this page; a screen that can't build says where */
function notBuiltText(button: 'below' | 'elsewhere' | 'none'): string {
    if (button === 'elsewhere') return 'Answer on the PC or a paired device.';
    const none =
        "This game's maps are built on your PC from your own game files, and none are built yet";
    return button === 'below' ? `${none}: press "Build maps" below.` : `${none}.`;
}

function noMapText(p: MapPlaceholderProps): string {
    const place = `"${p.locationLabel ?? ''}"`;
    switch (p.mapBuild) {
        case 'not-offered':
            return `No floorplan is registered for ${place}.`;
        case 'not-built':
            return notBuiltText(p.buildButton ?? 'none');
        case 'built':
            return `No map of ${place} was built from your game files.`;
        case 'unknown':
            return `No map of ${place} is loaded.`;
    }
}

const SCENE_OR_LOADING =
    "The game is loading or playing a scene: the map shows once you're playing.";
/* the phases with no place to map yet: a scene may play in one of its own, a load on either side (MAP-576) */
const NOT_PLAYING_TEXT: Partial<Record<GamePhase, string>> = {
    title: "On the game's title screen: the map shows once you're playing.",
    menu: "In the game's menus: the map shows once you're playing.",
    cutscene: SCENE_OR_LOADING,
    loading: SCENE_OR_LOADING,
};

function placeholderText(p: MapPlaceholderProps): string {
    if (!p.hasGame) return 'Waiting for an active game session on your PC…';
    if (p.mapStatus === 'loading') return 'Loading map…';
    if (p.mapStatus === 'failed') {
        return "Couldn't load this game's map data from the registry. It tries again when the PC reconnects.";
    }
    /* before the run has listed its parts it has not started building: say what it does */
    if (p.mapsJob?.state === 'running')
        return p.mapsJob.total === 0
            ? "Getting the game's files ready…"
            : p.mapsJob.gentle
              ? "Building this level's map slowly while you play…"
              : "Building this level's map…";
    if (p.mapsJob?.state === 'failed') {
        const why = p.mapsJob.error ?? `${p.mapsJob.failed} of ${p.mapsJob.total} parts failed`;
        return `The map could not be built: ${why}`;
    }
    if (p.nudgeCard) return p.nudgeCard.text;
    return (p.phase && NOT_PLAYING_TEXT[p.phase]) ?? noMapText(p);
}

/* the building sentence goes only with the game's own state: the registry's loading or failure,
 * and no game, come first in the text */
function buildShown(p: MapPlaceholderProps): boolean {
    if (!p.hasGame || p.mapStatus === 'loading' || p.mapStatus === 'failed') return false;
    return p.mapsJob?.state === 'running';
}

/** The Map panel for a location without a floorplan: the nudge still works, as text, with an AI set up. */
export function MapPlaceholder(props: MapPlaceholderProps) {
    const { nudgeCard, onNudge } = props;
    const building = buildShown(props);
    return (
        <div className="empty-panels-screen">
            <div className="empty-panels-card" aria-busy={building ? true : undefined}>
                <h2>{props.locationTitle}</h2>
                <p role={building ? 'status' : undefined}>{placeholderText(props)}</p>
                {props.hasGame && props.mapStatus === 'ready' && (
                    <AskOnly>
                        <div className="empty-restore-row">
                            <button
                                type="button"
                                className={`tool-btn ${nudgeCard ? 'active' : ''}`}
                                onClick={() => onNudge(1)}
                            >
                                <IconCompass />
                                <span>{nudgeCard ? 'Hide Nudge' : 'Nudge'}</span>
                            </button>
                            {nudgeCard && nudgeCard.tier === 1 && !nudgeCard.loading && (
                                <button
                                    type="button"
                                    className="tool-btn"
                                    onClick={() => onNudge(2)}
                                >
                                    <span>Clearer direction</span>
                                </button>
                            )}
                        </div>
                    </AskOnly>
                )}
            </div>
        </div>
    );
}
