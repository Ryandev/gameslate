import createDebug from 'debug';
import type { FetchFn } from '../../install/fetch-plugin.js';
import { parseGuideUrl } from '../guide-url.js';
import { iconFromBytes } from './icon-image.js';
import { ICON_MAX_FILE_BYTES } from './png-decode.js';

const log = createDebug('gameslate:guides');

/* a site's icon is at /favicon.ico or it is not found here: no page is read to look for a <link>,
 * so no stranger's HTML is parsed (#29) */
const ICON_PATH = '/favicon.ico';
const MAX_REDIRECTS = 3;

/** The body, or null when it passes `max` bytes (the rest is not read). */
async function readCapped(resp: Response, max: number): Promise<Uint8Array | null> {
    const declared = Number(resp.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) return null;
    const reader = resp.body?.getReader();
    if (!reader) return null;
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) {
            await reader.cancel();
            return null;
        }
        parts.push(value);
    }
    return Buffer.concat(parts);
}

/** What the site's `/favicon.ico` answered, or null: asked through the fetch it was handed, each
 * redirect held to the guide-address rules, the body capped. A site that doesn't answer is
 * expected, so a failure of the request is null; only that, never what is done with the bytes. */
async function downloadIcon(fetchFn: FetchFn, origin: string): Promise<Uint8Array | null> {
    let at = `${origin}${ICON_PATH}`;
    try {
        for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
            const resp = await fetchFn(at);
            if (resp.status >= 300 && resp.status < 400) {
                await resp.body?.cancel();
                const location = resp.headers.get('location');
                const next = location ? parseGuideUrl(new URL(location, at).href) : null;
                if (!next?.ok) return null;
                at = next.url;
                continue;
            }
            if (resp.status !== 200) {
                await resp.body?.cancel();
                return null;
            }
            return await readCapped(resp, ICON_MAX_FILE_BYTES);
        }
    } catch {
        /* Recovered: the site didn't answer: it has no icon here */
    }
    return null;
}

/**
 * The icon of the site at `origin` as the PNG the daemon keeps (GUIDES-12), or null: asked once,
 * when the guide is saved. A site with no icon, or one whose file isn't a usable picture, leaves
 * the guide without one. A throw from the decoder is a bug and is not caught here: the save
 * fails loudly and the log shows it, instead of every site quietly getting a letter tile.
 */
export async function fetchGuideIcon(fetchFn: FetchFn, origin: string): Promise<Buffer | null> {
    const bytes = await downloadIcon(fetchFn, origin);
    if (bytes === null) return null;
    const icon = iconFromBytes(bytes);
    if (!icon.ok) log('no icon for %s: %s', new URL(origin).host, icon.problem);
    return icon.ok ? icon.png : null;
}
