import type { PackTheme, StatusStripView } from '@mabelguide/sdk';
import type { PanelId } from './settings/appConfig.js';
import { makeIconUrl } from './widgets/common.js';
import type { GuideContext } from './prompt/guide-context.js';
import { guideContext } from './prompt/guide-context.js';
import { showAreaPin } from './hooks/useViewedArea.js';
import type { AppModel } from './hooks/useAppModel.js';
import { lastPlayedTitle, type StreamStatus } from './banners/NoGameBanner.js';

/* What the App's slots derive from the app model, kept here so App.tsx stays a layout. */

/* the Reference and Walkthrough's links to icons, the map and the chat */
export function guideFor(m: AppModel): GuideContext {
    return guideContext({
        catalogue: m.pack?.catalogue,
        gameId: m.gameId,
        localIcons: m.localAssets.icons,
        imageExt: m.localAssets.imageExt,
        gameState: m.gameState,
        level: m.spoilers.scope.level,
        locMap: m.locMap,
        nextGoal: m.spoilers.scope.nextGoal ?? null,
        locationNames: m.manifest?.locations,
        art: {
            rev: m.localAssets.rev,
            maps: m.localAssets.maps,
            actors: m.localAssets.actors,
            actorNotes: m.actorNotes,
        },
        showInArea: (locationId, lm, layerId) =>
            showAreaPin(
                {
                    gameId: m.gameId,
                    setViewedArea: m.shell.setViewedArea,
                    showSpotlight: m.live.showSpotlight,
                    setActivePanel: m.setActivePanel,
                    followNow: m.shell.followMemo.now,
                },
                locationId,
                lm,
                layerId,
            ),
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
        manifestTitle: m.manifest?.title,
        packTitle: m.pack?.title,
    });
}

/** The theme on screen: the game's while it streams, the stock one (none) otherwise (SHELL-23). */
export function themeShown(m: AppModel, live: boolean): PackTheme | undefined {
    return live ? m.pack?.theme : undefined;
}

/** The game's logo for the header, once the player's assets have it. */
export function logoOf(m: AppModel, live: boolean): { src: string; alt: string } | null {
    const id = themeShown(m, live)?.logo;
    const src = id
        ? makeIconUrl(m.live.gameId, m.localAssets.icons, m.localAssets.imageExt)(id)
        : null;
    return src && m.pack ? { src, alt: m.pack.title } : null;
}

/** A tab's icon from the game's theme, once the player's assets have it. */
export function tabIconOf(m: AppModel, live: boolean): (panel: PanelId) => string | null {
    const icons = themeShown(m, live)?.tabIcons ?? {};
    const url = makeIconUrl(m.live.gameId, m.localAssets.icons, m.localAssets.imageExt);
    return panel => url(icons[panel]);
}

/** The theme's names for the panels; a panel without one keeps the app's. */
export function tabTitlesOf(m: AppModel, live: boolean): Partial<Record<PanelId, string>> {
    return themeShown(m, live)?.tabTitles ?? {};
}

/** The place shown, as the map's corner names it. */
/** `viewed`: set while the map shows another place than the player's (MAP-310): the tabs of the
 * player's own place, beside the one for this place, and what picking one does */
export type Place = {
    title: string;
    viewed?: { tabs: { id: string; label: string }[]; onPick: (id: string) => void };
};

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
