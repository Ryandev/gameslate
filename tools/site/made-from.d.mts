import type { Fetch } from './github.mjs';
import type { SupportData } from './support.mjs';
export const RETRY_MS: number;
/** What the published site lists of each plugin, and the newest releases it refused. */
export interface MadeFrom {
    plugins: Map<string, string>;
    /** Each game it lists, by its id, with its plugin's. */
    games: Map<string, unknown>;
    refused: Map<string, { version: string; at: number }>;
}
export function madeFromOf(support: SupportData): {
    mabel: string;
    plugins: Record<string, string>;
    games: Record<string, string>;
    refused: Record<string, { version: string; at: number }>;
};
export function readMadeFrom(options: { fetch: Fetch; now: () => number }): Promise<MadeFrom>;
