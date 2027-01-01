import type { Fetch, Pin } from './github.mjs';
import type { MadeFrom } from './made-from.mjs';
import type { SupportData, SupportPlugin } from './support.mjs';
/** A newest release the site can't list: its version, or '' where it has none, and what is listed instead. */
export interface Refusal {
    id: string;
    version: string;
    why: string;
    shown: string;
}
export function pluginsOut(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    gh: (args: string[]) => string;
    mabel: Required<Pick<SupportData, 'release' | 'sdk' | 'brings'>>;
    live: MadeFrom;
}): Promise<{ plugins: SupportPlugin[]; refusals: Refusal[] }>;
