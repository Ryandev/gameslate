import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { downloadInputName, type PluginDownload } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';
import { download, sha256Of, type FetchFn } from '../install/fetch-plugin.js';
import { publicOnlyFetch, type LookupFn } from '../install/public-host.js';

/*
 * The files from the web a game's asset code reads (docs/plugin-architecture.md, "Closing the
 * sandbox", item 2). The core fetches each one when a job needs it, over https from public hosts
 * only (each redirect checked: install/fetch-plugin.ts), refuses it unless its sha256 is the
 * manifest's, and keeps it under the data folder named by that hash, so a second job, or another
 * plugin pinning the same bytes, fetches nothing. The asset code reads it like a player's file.
 */

/** The largest file a plugin may declare as a download; the sandbox reads it in pieces. */
export const DOWNLOAD_MAX_BYTES = 64 * 1024 * 1024;

/* per request, the body included: 64 MB must arrive over the PC's Wi-Fi */
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

/** A download that couldn't be fetched or failed its checks (not a disk failure saving it):
 * the message names it, and the reason names its URL. */
export class DownloadFailedError extends Error {
    constructor(d: PluginDownload, reason: string) {
        super(`Download ${d.id} failed: ${reason}`);
        this.name = 'DownloadFailedError';
    }
}

export class DownloadCache {
    constructor(
        private readonly dir: string,
        private readonly fetchFn: FetchFn,
        private readonly log: (line: string) => void,
    ) {}

    /** The cached file holding `d`'s bytes, fetched and checked first if it isn't there. */
    async fileFor(d: PluginDownload): Promise<string> {
        const file = path.join(this.dir, d.sha256);
        if (fs.existsSync(file)) return file;
        this.log(`[downloads] fetching ${d.url}`);
        const { body } = await download(this.fetchFn, d.url, DOWNLOAD_MAX_BYTES, d.url).catch(
            (e: unknown) => {
                throw new DownloadFailedError(d, e instanceof Error ? e.message : String(e));
            },
        );
        const actual = sha256Of(body);
        if (actual !== d.sha256)
            throw new DownloadFailedError(
                d,
                `${d.url} has sha256 ${actual}, the plugin pins ${d.sha256}`,
            );
        /* a failure from here on is the PC's disk, not the download: it isn't a DownloadFailedError */
        fs.mkdirSync(this.dir, { recursive: true });
        /* written whole, then renamed: a file under its hash's name is always the checked bytes */
        const partial = `${file}.${randomUUID()}.partial`;
        try {
            fs.writeFileSync(partial, body);
            replaceFile(partial, file);
        } catch (e) {
            fs.rmSync(partial, { force: true });
            throw e;
        }
        return file;
    }
}

/** The daemon's cache: fetched from public hosts only, `lookup` resolving each name first. */
export function publicDownloadCache(
    dir: string,
    lookup: LookupFn,
    log: (line: string) => void,
): DownloadCache {
    return new DownloadCache(dir, publicOnlyFetch(lookup, fetch, DOWNLOAD_TIMEOUT_MS), log);
}

type DownloadInput = { path: string; name: string };

/** A job's inputs for a game's downloads, each fetched (or found cached) first; stops fetching
 * once `stopped` says the job was cancelled. */
export async function downloadInputs(
    cache: Pick<DownloadCache, 'fileFor'>,
    downloads: readonly PluginDownload[],
    stopped: () => boolean = () => false,
): Promise<DownloadInput[]> {
    const inputs: DownloadInput[] = [];
    for (const d of downloads) {
        if (stopped()) break;
        inputs.push({ path: await cache.fileFor(d), name: downloadInputName(d.id) });
    }
    return inputs;
}

/** For the CLI: the downloads' inputs, or null once a failed one is reported in one line (a
 * player's network problem, not a bug: no stack). Any other error still throws. */
export async function downloadInputsOrReport(
    cache: Pick<DownloadCache, 'fileFor'>,
    downloads: readonly PluginDownload[],
    report: (line: string) => void,
): Promise<DownloadInput[] | null> {
    try {
        return await downloadInputs(cache, downloads);
    } catch (e) {
        if (!(e instanceof DownloadFailedError)) throw e;
        report(e.message);
        return null;
    }
}
