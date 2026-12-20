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
import type { GamePhase, JobStatus, ServedPackData } from '@gameslate/sdk';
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
    if (page === 'settings') return 'Settings';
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
                    className={`tool-btn icon-only fm-topbar-cog ${current === 'settings' ? 'active' : ''}`}
                    data-panel-tab="settings"
                    aria-label="Settings"
                    aria-current={current === 'settings' ? 'page' : undefined}
                    onClick={props.onOpenSettings}
                >
                    <IconCog />
                </button>
            </div>
        </header>
    );
}

interface MapPlaceholderProps {
    locationTitle: string;
    /** the location's display name or id, when a game is running */
    locationLabel: string | undefined;
    hasGame: boolean;
    /** the game's phase, when a game is running: on its title screen or in its menus there is no
     * place to map yet (MAP-35) */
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

function noMapText(p: MapPlaceholderProps): string {
    const place = `"${p.locationLabel ?? ''}"`;
    switch (p.mapBuild) {
        case 'not-offered':
            return `No floorplan is registered for ${place}.`;
        case 'not-built':
            return (
                "This game's maps are built on your PC from your own game files, and none are " +
                'built yet: open the cog (⚙) and press "Build maps".'
            );
        case 'built':
            return `No map of ${place} was built from your game files.`;
        case 'unknown':
            return `No map of ${place} is loaded.`;
    }
}

function placeholderText(p: MapPlaceholderProps): string {
    if (!p.hasGame) return 'Waiting for an active game session on your PC…';
    if (p.mapStatus === 'loading') return 'Loading map…';
    if (p.mapStatus === 'failed') {
        return "Couldn't load this game's map data from the registry. It tries again when the PC reconnects.";
    }
    /* before the run has listed its parts it has not started building: say what it does */
    if (p.mapsJob?.state === 'running')
        return p.mapsJob.total === 0 ? "Getting the game's files ready…" : 'Building the map…';
    if (p.mapsJob?.state === 'failed') {
        const why = p.mapsJob.error ?? `${p.mapsJob.failed} of ${p.mapsJob.total} parts failed`;
        return `The map could not be built: ${why}`;
    }
    if (p.nudgeCard) return p.nudgeCard.text;
    if (p.phase === 'title')
        return "On the game's title screen: the map shows once you're playing.";
    if (p.phase === 'menu') return "In the game's menus: the map shows once you're playing.";
    return noMapText(p);
}

/** A map build's count where the map will be (MAP-45): parts through of the run's total, as the
 * PC reports them; before the run has listed its parts, no bar (nothing to count yet). */
function MapsJobProgress(props: { job: JobStatus }) {
    const { done, total } = props.job;
    if (total === 0) return null;
    const text = `${done} of ${total} parts built`;
    return (
        <div
            className="map-build"
            data-testid="map-build-progress"
            data-done={done}
            data-total={total}
        >
            <div
                className="map-build-bar"
                role="progressbar"
                aria-label="Building the map"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={done}
                aria-valuetext={text}
            >
                <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
            </div>
            <p className="map-build-count">{text}</p>
        </div>
    );
}

/* the count goes with the building sentence only: the registry's own loading or failure, and
 * no game, come first in the text */
function buildShown(p: MapPlaceholderProps): JobStatus | null {
    if (!p.hasGame || p.mapStatus === 'loading' || p.mapStatus === 'failed') return null;
    return p.mapsJob?.state === 'running' ? p.mapsJob : null;
}

/** The Map panel for a location without a floorplan: the nudge still works, as text. */
export function MapPlaceholder(props: MapPlaceholderProps) {
    const { nudgeCard, onNudge } = props;
    const building = buildShown(props);
    return (
        <div className="empty-panels-screen">
            <div className="empty-panels-card" aria-busy={building ? true : undefined}>
                <h2>{props.locationTitle}</h2>
                <p role={building ? 'status' : undefined}>{placeholderText(props)}</p>
                {building && <MapsJobProgress job={building} />}
                {props.hasGame && props.mapStatus === 'ready' && (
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
                            <button type="button" className="tool-btn" onClick={() => onNudge(2)}>
                                <span>Clearer direction</span>
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
