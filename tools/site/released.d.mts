import type { SupportData } from './support.mjs';
export function newestRelease(options: {
    fetch: (url: string, init: { headers: Record<string, string> }) => Promise<Response>;
    token?: string;
    root?: string;
    kept?: string;
}): Promise<{ version: string; support: SupportData }>;
