import type { Fetch, Pin } from './site/github.mjs';
export function look(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    now?: () => number;
}): Promise<{ behind: string[]; refused: string[] }>;
