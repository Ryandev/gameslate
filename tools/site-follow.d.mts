import type { Fetch, Pin } from './site/github.mjs';
export function behind(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    now?: () => number;
}): Promise<string[]>;
