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
            if (m.panels.chat) m.setActivePanel('chat');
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
