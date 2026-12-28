import type { ReactNode } from 'react';
import { AiReadyContext, aiReady } from './chat/canAsk.js';
import type { AppModel } from './hooks/useAppModel.js';
import { DroppedByProvider } from './widgets/DroppedByLine.js';
import { SpoilersProvider } from './widgets/Spoilers.js';

/** What every page of the game reads from the app: the level's spoiler scope, the enemy notes an item's card names enemies from (ITEMS-93), and whether an AI is set up (CHAT-13). */
export function PageContexts({ m, children }: { m: AppModel; children: ReactNode }) {
    return (
        <AiReadyContext.Provider value={aiReady(m.prefs.llmSettings)}>
            <SpoilersProvider value={m.spoilers}>
                <DroppedByProvider
                    value={{
                        notes: m.actorNotes,
                        problem: m.actorNotesProblem,
                        show: m.showEnemy,
                    }}
                >
                    {children}
                </DroppedByProvider>
            </SpoilersProvider>
        </AiReadyContext.Provider>
    );
}
