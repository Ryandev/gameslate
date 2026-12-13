/* Reading the AI prompt's LIVE_STATE block in tests (CHAT-08). */

export const MAX_KEYS = 4000;
export const MAX_ID_CHARS = 200;
/** plugin text as long as the state allows, unlike any word the prompt writes itself */
export const secret = (i: number) => `leak${i}_`.padEnd(MAX_ID_CHARS, 'Q');

export const many = <T>(n: number, f: (i: number) => T) =>
    Array.from({ length: n }, (_, i) => f(i));

/** the LIVE_STATE JSON as the prompt writes it */
export function block(prompt: string): string {
    const start = prompt.indexOf('LIVE_STATE:\n') + 'LIVE_STATE:\n'.length;
    return prompt.slice(start).split('\n\n')[0] ?? '';
}

export interface LiveState {
    location: string;
    timeOrDifficulty?: string;
    inventory: unknown;
    equipped: string;
    counters: Record<string, string>;
    flags: Record<string, boolean>;
    allObjectivesStatus: Record<string, string>;
    stageObjectives: unknown[];
    progressFacts?: string[];
    activeEnemiesInArea?: string[];
    recentEvents: string[];
    notShown?: string;
}
