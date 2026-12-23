import type { PluginManifest } from '@gameslate/sdk';
import type { ConsentAnswers } from './consent-messages.js';
import type { ConsentEntry } from './reading-consents.js';
import { shownText } from './consent-facts.js';

/* The answers kept, one row for each plugin and game, as Settings lists them (SETTINGS-119): Never
 * if any of the pair's answers is Never. A plugin that is gone, or no longer lists the game, has
 * only its ids to show, and the row says it is not offered now. */
export function answerRows(
    entries: readonly ConsentEntry[],
    manifests: readonly PluginManifest[],
): ConsentAnswers {
    const rows = new Map<string, ConsentAnswers['answers'][number]>();
    for (const e of entries) {
        const owner = manifests.find(m => m.id === e.pluginId);
        const game = owner?.games.find(g => g.id === e.gameId);
        const key = `${e.pluginId}\u0000${e.gameId}`;
        const before = rows.get(key);
        if (before) {
            if (e.answer === 'never') before.answer = 'never';
            continue;
        }
        rows.set(key, {
            plugin: { id: e.pluginId, name: owner ? shownText(owner.name) : e.pluginId },
            game: { id: e.gameId, name: game ? shownText(game.title) : e.gameId },
            answer: e.answer,
            offered: game !== undefined,
        });
    }
    return { answers: [...rows.values()] };
}
