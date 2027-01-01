import type { Fetch } from './github.mjs';
export const RETRY_MS: number;
/** What the published site lists of each plugin, and the newest releases it refused. */
export interface MadeFrom {
    plugins: Map<string, string>;
    refused: Map<string, { version: string; at: number }>;
}
export function readMadeFrom(options: { fetch: Fetch; now: () => number }): Promise<MadeFrom>;
