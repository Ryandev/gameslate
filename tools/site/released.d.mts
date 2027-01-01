import type { Fetch, Pin } from './github.mjs';
import type { SupportData } from './support.mjs';
export function newestRelease(options: {
    fetch: Fetch;
    token?: string;
    root?: string;
    kept?: string;
}): Promise<{ version: string; sdk: string; support: SupportData }>;
export function newestPlugins(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    gh: (args: string[]) => string;
}): Promise<SupportData['plugins']>;
export function siteData(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    gh: (args: string[]) => string;
    root?: string;
    kept?: string;
}): Promise<{ version: string; support: SupportData }>;
