import type { ComponentType } from 'react';
import type { ServedPackData } from '@gameslate/sdk';
import type { PanelId } from '../appConfig.js';
import {
    IconBook,
    IconChat,
    IconCog,
    IconCompass,
    IconMap,
    IconMissions,
    IconPack,
} from '../icons.js';
import type { NudgeCardState } from '../map-types.js';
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
const TAB_LABEL: Record<PanelId, string> = {
    map: 'Map',
    inventory: 'Inventory',
    missions: 'Missions',
    reference: 'Ref',
    chat: 'Chat',
};

function CornerCog({ onOpenSettings }: { onOpenSettings: () => void }) {
    return (
        <div className="floating-corner-cog">
            <button
                type="button"
                className="tool-btn icon-only"
                aria-label="Global settings"
                onClick={onOpenSettings}
            >
                <IconCog />
            </button>
        </div>
    );
}

/** What the app shows: a panel, or Settings (the bar's cog). */
export type Page = PanelId | 'settings';

interface TopBarProps {
    enabledPanels: readonly PanelId[];
    current: Page;
    onSelect: (page: Page) => void;
    onOpenSettings: () => void;
    /** the game's logo (its pack's theme, extracted from the player's files) */
    logo: { src: string; alt: string } | null;
    /** the game's own icon for a tab, where its theme names one the player's assets have */
    tabIconSrc: (panel: PanelId) => string | null;
    /** the theme's names for the panels, in our own words; a panel without one keeps the app's */
    titles: Partial<Record<PanelId, string>>;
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
 * settings cog on the right. A tab is its icon; the panel shown adds its name (every tab does
 * where the bar has room, the stylesheet's call). Options live in each page, not here.
 */
export function TopBar(props: TopBarProps) {
    const { current } = props;
    return (
        <header className="fm-topbar">
            <div className="fm-topbar-logo">
                {props.logo && (
                    <img className="fm-logo" src={props.logo.src} alt={props.logo.alt} />
                )}
            </div>
            <nav className="fm-panel-tabs" aria-label="Active Panel">
                {props.enabledPanels.map(pid => {
                    const name = props.titles[pid] ?? TAB_LABEL[pid];
                    return (
                        <button
                            key={pid}
                            type="button"
                            className={`fm-tab ${current === pid ? 'active' : ''}`}
                            data-panel-tab={pid}
                            aria-label={name}
                            aria-current={current === pid ? 'page' : undefined}
                            onClick={() => props.onSelect(pid)}
                        >
                            <TabIcon panel={pid} gameIconSrc={props.tabIconSrc(pid)} />
                            <span className="fm-tab-name">{name}</span>
                        </button>
                    );
                })}
            </nav>
            <div className="fm-topbar-end">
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
    isSinglePanel: boolean;
    onOpenSettings: () => void;
    locationTitle: string;
    /** the location's display name or id, when a game is running */
    locationLabel: string | undefined;
    hasGame: boolean;
    /** whether this game's map data has loaded yet */
    mapStatus: RegistryStatus;
    /** whether this game's maps are built on the PC from the player's files, and if so whether
     * any have been */
    mapBuild: MapBuild;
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
    if (p.nudgeCard) return p.nudgeCard.text;
    return noMapText(p);
}

/** The Map panel for a location without a floorplan: the nudge still works, as text. */
export function MapPlaceholder(props: MapPlaceholderProps) {
    const { nudgeCard, onNudge } = props;
    return (
        <div className="empty-panels-screen">
            {props.isSinglePanel && <CornerCog onOpenSettings={props.onOpenSettings} />}
            <div className="empty-panels-card">
                <h2>{props.locationTitle}</h2>
                <p>{placeholderText(props)}</p>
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
