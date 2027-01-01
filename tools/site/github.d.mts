export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;
export interface Pin {
    id: string;
    repo: string;
    version: string;
}
export function oneLine(error: unknown): string;
export function ask(options: {
    fetch: Fetch;
    token?: string;
    what: string;
    url: string;
    accept: string;
    mayLack?: boolean;
}): Promise<unknown>;
export function latestVersion(options: {
    fetch: Fetch;
    token?: string;
    repo: string;
    filesOf: (version: string) => string[];
}): Promise<string>;
export function newestPins(options: {
    fetch: Fetch;
    token?: string;
    pins: readonly Pin[];
}): Promise<Pin[]>;
