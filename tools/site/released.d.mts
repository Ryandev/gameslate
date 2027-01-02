import type { execFileSync } from 'node:child_process';
import type { Fetch, Pin } from './github.mjs';
import type { Refusal } from './plugins-out.mjs';
import type { SupportData } from './support.mjs';
export function newestRelease(options: {
    fetch: Fetch;
    token?: string;
    root?: string;
    kept?: string;
}): Promise<{
    version: string;
    sdk: string;
    support: SupportData;
    windowsBuilds: string[];
    manifestBuilds: { id: string; name: string; kind?: string }[];
}>;
export function runGh(args: string[], exec?: typeof execFileSync): string;
export function siteData(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
    gh: (args: string[]) => string;
    root?: string;
    kept?: string;
    now?: () => number;
}): Promise<{ version: string; support: SupportData; refusals: Refusal[] }>;
