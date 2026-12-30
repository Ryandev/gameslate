import type { PluginManifest } from '@mabelguide/sdk';
import type { ConsentAnswers } from './consent-messages.js';
import type { ConsentsNow } from './reading-consents.js';
import { shownText } from './consent-facts.js';

/* The answers kept, one row for each plugin and game, as Settings lists them (SETTINGS-119): Allowed
 * for some builds and Never for others when the pair has both. A plugin that is gone, or no longer lists the game, has
 * only its ids to show, and the row says it is not offered now. */
export function answerRows(
    consents: ConsentsNow,
    manifests: readonly PluginManifest[],
): ConsentAnswers {
    const rows = new Map<string, ConsentAnswers['answers'][number]>();
    for (const e of consents.entries) {
        const owner = manifests.find(m => m.id === e.pluginId);
        const game = owner?.games.find(g => g.id === e.gameId);
        const key = `${e.pluginId}\u0000${e.gameId}`;
        const before = rows.get(key);
        if (before) {
            /* Allow for one build and Never for another is neither: the row says both */
            if (e.answer !== before.answer) before.answer = 'some';
            continue;
        }
        rows.set(key, {
            plugin: { id: e.pluginId, name: owner ? shownText(owner.name) : e.pluginId },
            game: { id: e.gameId, name: game ? shownText(game.title) : e.gameId },
            answer: e.answer,
            offered: game !== undefined,
        });
    }
    return {
        problem: consents.kind === 'problem' ? consents.reason : null,
        answers: [...rows.values()],
    };
}

/** The answers kept for one plugin and game. */
export const answersFor = (consents: ConsentsNow, pluginId: string, gameId: string) =>
    consents.entries.filter(e => e.pluginId === pluginId && e.gameId === gameId);
