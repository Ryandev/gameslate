import type { ReactNode } from 'react';
import { AiReadyContext, aiReady } from './chat/canAsk.js';
import type { AppModel } from './hooks/useAppModel.js';
import { SpoilersProvider } from './widgets/Spoilers.js';

/** What every page of the game reads from the app: the level's spoiler scope, and whether an AI is set up (CHAT-13). */
export function PageContexts({ m, children }: { m: AppModel; children: ReactNode }) {
    return (
        <AiReadyContext.Provider value={aiReady(m.prefs.llmSettings)}>
            <SpoilersProvider value={m.spoilers}>{children}</SpoilersProvider>
        </AiReadyContext.Provider>
    );
}
