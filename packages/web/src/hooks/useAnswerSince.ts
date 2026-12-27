import { useState } from 'react';

/** Whether `data` was received after this game was wanted: the list `usePlugins` keeps across
 * games is the last game's until the first answer for this one. */
export function useAnswerSince(game: string | null, data: unknown): boolean {
    const [from, setFrom] = useState<{ game: string | null; data: unknown }>({ game, data });
    if (from.game !== game) setFrom({ game, data });
    return game !== null && data !== null && data !== from.data;
}
