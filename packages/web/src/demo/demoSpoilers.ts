import { SPOILERS_KEY, SpoilerPrefsSchema, type SpoilerPrefs } from '../spoilers/spoiler-prefs.js';

/**
 * The demo shows everything and asks nothing (DEMO-27): the app hides its page body until its
 * first-open spoiler question is answered for a game, and a visitor to a demo has no use for it.
 * What the visitor already chose is left as it is.
 */
export function seedDemoSpoilers(
    storage: Pick<Storage, 'getItem' | 'setItem'>,
    gameId: string,
): void {
    let saved: unknown = null;
    try {
        saved = JSON.parse(storage.getItem(SPOILERS_KEY) ?? 'null');
    } catch {
        /* Recovered: not JSON: never saved */
    }
    const have = SpoilerPrefsSchema.safeParse(saved);
    if (have.success && gameId in have.data.games) return;
    try {
        const prefs: SpoilerPrefs = have.success
            ? {
                  ...have.data,
                  games: { ...have.data.games, [gameId]: { level: 'all', reveals: [] } },
              }
            : { startLevel: 'all', games: { [gameId]: { level: 'all', reveals: [] } } };
        storage.setItem(SPOILERS_KEY, JSON.stringify(prefs));
    } catch {
        /* Recovered: storage refused (a private window): the question then shows, and the visitor answers it */
    }
}
