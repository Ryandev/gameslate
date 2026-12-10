import type { StatusStripView } from '@gameslate/sdk';
import type { PanelId } from './appConfig.js';
import { makeIconUrl } from './widgets/common.js';
import type { GuideContext } from './guide-context.js';
import { guideContext } from './guide-context.js';
import type { AppModel } from './hooks/useAppModel.js';
import { lastPlayedTitle, type StreamStatus } from './NoGameBanner.js';

/* What the App's slots derive from the app model, kept here so App.tsx stays a layout. */

/* the Reference and Walkthrough's links to icons, the map and the chat */
export function guideFor(m: AppModel): GuideContext {
    return guideContext({
        catalogue: m.pack?.catalogue,
        gameId: m.gameId,
        localIcons: m.localAssets.icons,
        gameState: m.gameState,
        locMap: m.locMap,
        locationNames: m.manifest?.locations,
        routeTo: m.way.plotRouteToLandmark,
        ask: prompt => {
            if (m.nav.enabledPanels.includes('chat')) m.setActivePanel('chat');
            void m.chat.askCompanion(prompt);
        },
    });
}

export function lastPlayedOf(m: AppModel, stream: StreamStatus): string | null {
    return lastPlayedTitle({
        stream,
        gameId: m.gameId,
        gameState: m.gameState,
        manifestTitle: m.manifest?.title,
        packTitle: m.pack?.title,
    });
}

/** The game's logo for the header, once the player's assets have it. */
export function logoOf(m: AppModel): { src: string; alt: string } | null {
    const id = m.pack?.theme?.logo;
    const src = id ? makeIconUrl(m.live.gameId, m.localAssets.icons)(id) : null;
    return src && m.pack ? { src, alt: m.pack.title } : null;
}

/** A tab's icon from the game's theme, once the player's assets have it. */
export function tabIconOf(m: AppModel): (panel: PanelId) => string | null {
    const icons = m.pack?.theme?.tabIcons ?? {};
    const url = makeIconUrl(m.live.gameId, m.localAssets.icons);
    return panel => url(icons[panel]);
}

/** The theme's names for the panels; a panel without one keeps the app's. */
export function tabTitlesOf(m: AppModel): Partial<Record<PanelId, string>> {
    return m.pack?.theme?.tabTitles ?? {};
}

/** The place shown, as the map's corner names it. */
/** where the player is, as the map's chrome shows it, with the pack's status strip (a clock) when
 * it has one: the map has no column, so it draws the strip in its own top chrome (SHELL-14) */
export type Place = { title: string; lastPlayed: boolean; strip?: StatusStripView | null };

/**
 * The age, form or act to show with the meters, or '' when the pack's status strip, shown above
 * every page, already says it (MM's clock strip reads "Day 1": "say a thing once").
 */
export function contextNotInStrip(
    label: string,
    strip: Pick<StatusStripView, 'label' | 'detail' | 'right'> | null,
): string {
    if (!label || !strip) return label;
    const said = [strip.label, strip.detail, strip.right].join(' ').toLowerCase();
    return said.includes(label.toLowerCase()) ? '' : label;
}
