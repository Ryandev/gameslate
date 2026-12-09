import type { ComponentType } from 'react';
import type { ServedPackData } from '@gameslate/sdk';
import type { PanelId, PanelVisibility } from '../appConfig.js';
import {
    IconBook,
    IconChat,
    IconCog,
    IconCompass,
    IconMap,
    IconMissions,
    IconPack,
    IconSliders,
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

interface AllPanelsHiddenProps {
    panels: PanelVisibility;
    panelAvailable: (p: PanelId) => boolean;
    onChangePanels: (next: PanelVisibility) => void;
    onOpenSettings: () => void;
}

/** Every panel is switched off on this screen: offer them back (the cog stays reachable). */
export function AllPanelsHidden({
    panels,
    panelAvailable,
    onChangePanels,
    onOpenSettings,
}: AllPanelsHiddenProps) {
    const show = (p: PanelId) => onChangePanels({ ...panels, [p]: true });
    return (
        <div className="empty-panels-screen">
            <CornerCog onOpenSettings={onOpenSettings} />
            <div className="empty-panels-card">
                <h2>All panels hidden on this screen</h2>
                <p>
                    Choose a panel to show on this device, or open Settings in the top-right corner.
                </p>
                <div className="empty-restore-row">
                    {panelAvailable('map') && (
                        <button type="button" className="tool-btn" onClick={() => show('map')}>
                            <IconMap />
                            <span>Show Map</span>
                        </button>
                    )}
                    <button type="button" className="tool-btn" onClick={() => show('inventory')}>
                        <IconPack />
                        <span>Show Inventory</span>
                    </button>
                    <button type="button" className="tool-btn" onClick={() => show('missions')}>
                        <IconMissions />
                        <span>Show Missions</span>
                    </button>
                    {panelAvailable('reference') && (
                        <button
                            type="button"
                            className="tool-btn"
                            onClick={() => show('reference')}
                        >
                            <IconBook />
                            <span>Show Reference</span>
                        </button>
                    )}
                    <button type="button" className="tool-btn" onClick={() => show('chat')}>
                        <IconChat />
                        <span>Show Chat</span>
                    </button>
                </div>
            </div>
        </div>
    );
}

interface TopBarProps {
    enabledPanels: readonly PanelId[];
    currentPanel: PanelId;
    onSelect: (panel: PanelId) => void;
    locationTitle: string;
    /** the state shown is the last game's, not a running one */
    lastPlayed: boolean;
    openPanelOptions: PanelId | null;
    setOpenPanelOptions: (panel: PanelId | null) => void;
    onOpenSettings: () => void;
    /** the game's logo (its pack's theme, extracted from the player's files) */
    logo: { src: string; alt: string } | null;
    /** the game's own icon for a tab, where its theme names one the player's assets have */
    tabIconSrc: (panel: PanelId) => string | null;
    /** the theme's plate navigation and its titles (`nav: 'plates'`), or null for tabs */
    plateTitles: Partial<Record<PanelId, string>> | null;
}

/** A pause menu's way round its pages: the panel shown on a title plate, plates to the panels
 * either side (wrapping round), and a dot per panel. */
function PlateNav(props: {
    panels: readonly PanelId[];
    current: PanelId;
    onSelect: (panel: PanelId) => void;
    titles: Partial<Record<PanelId, string>>;
}) {
    const { panels, current, onSelect } = props;
    const titleOf = (pid: PanelId) => props.titles[pid] ?? TAB_LABEL[pid];
    const at = panels.indexOf(current);
    const prev = panels[(at - 1 + panels.length) % panels.length];
    const next = panels[(at + 1) % panels.length];
    const side = (pid: PanelId | undefined, arrow: string, which: string) =>
        pid && (
            <button
                type="button"
                className="fm-side-plate"
                aria-label={`${which}: ${titleOf(pid)}`}
                onClick={() => onSelect(pid)}
            >
                <span aria-hidden="true">{arrow}</span>
                <span className="fm-side-plate-name">{titleOf(pid)}</span>
            </button>
        );
    return (
        <nav className="fm-plates" aria-label="Active Panel">
            <div className="fm-plates-row">
                {side(prev, '◀', 'Previous')}
                <div className="fm-title-plate" aria-current="page">
                    {titleOf(current)}
                </div>
                {side(next, '▶', 'Next')}
            </div>
            <div className="fm-plate-dots">
                {panels.map(pid => (
                    <button
                        key={pid}
                        type="button"
                        className={`fm-plate-dot ${pid === current ? 'on' : ''}`}
                        data-panel-tab={pid}
                        aria-label={titleOf(pid)}
                        onClick={() => onSelect(pid)}
                    />
                ))}
            </div>
        </nav>
    );
}

/** With two or more panels on a screen: tabs, the game's logo, the panel's options toggle and the
 * settings cog. */
export function TopBar(props: TopBarProps) {
    const { currentPanel, openPanelOptions } = props;
    return (
        <header className={`fm-topbar ${props.plateTitles ? 'has-plates' : ''}`}>
            {props.plateTitles ? (
                <PlateNav
                    panels={props.enabledPanels}
                    current={currentPanel}
                    onSelect={props.onSelect}
                    titles={props.plateTitles}
                />
            ) : (
                <>
                    <nav className="fm-panel-tabs" aria-label="Active Panel">
                        {props.enabledPanels.map(pid => {
                            const Icon = TAB_ICON[pid];
                            const gameIcon = props.tabIconSrc(pid);
                            return (
                                <button
                                    key={pid}
                                    type="button"
                                    className={`fm-tab ${currentPanel === pid ? 'active' : ''}`}
                                    data-panel-tab={pid}
                                    onClick={() => props.onSelect(pid)}
                                >
                                    {gameIcon ? (
                                        <img className="fm-tab-icon" src={gameIcon} alt="" />
                                    ) : (
                                        <Icon />
                                    )}
                                    <span>{TAB_LABEL[pid]}</span>
                                </button>
                            );
                        })}
                    </nav>
                    {props.logo && (
                        <img className="fm-logo" src={props.logo.src} alt={props.logo.alt} />
                    )}
                </>
            )}

            <div className="fm-topbar-right">
                <span className="fm-stage-caption">
                    {props.lastPlayed
                        ? `Last played · ${props.locationTitle}`
                        : props.locationTitle}
                </span>
                {currentPanel !== 'reference' ? (
                    <button
                        type="button"
                        className={`tool-btn icon-only ${openPanelOptions === currentPanel ? 'active' : ''}`}
                        aria-label={`${currentPanel} panel options`}
                        title="Panel options"
                        onClick={() =>
                            props.setOpenPanelOptions(
                                openPanelOptions === currentPanel ? null : currentPanel,
                            )
                        }
                    >
                        <IconSliders />
                    </button>
                ) : (
                    /* keeps the slot, so the tabs and the cog don't move when switching tabs */
                    <span className="tool-btn icon-only topbar-slot-empty" aria-hidden="true" />
                )}
                <button
                    type="button"
                    className="tool-btn icon-only"
                    aria-label="Global settings"
                    title="Panels, screens & pairing"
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
