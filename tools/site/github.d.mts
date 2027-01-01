export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;
export interface Pin {
    id: string;
    repo: string;
    version: string;
}
/** A pinned plugin at its newest release; `misfit` says why that is none to have. */
export interface NewestPin extends Pin {
    misfit?: string;
}
export class Misfit extends Error {
    constructor(message: string, options?: { version?: string; cause?: unknown });
    version: string;
}
export class NoAnswer extends Error {}
export function pluginFilesOf(id: string): (version: string) => string[];
export function checkStillOut(options: {
    fetch: Fetch;
    token?: string;
    repo: string;
    version: string;
    filesOf: (version: string) => string[];
}): Promise<void>;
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
}): Promise<NewestPin[]>;
