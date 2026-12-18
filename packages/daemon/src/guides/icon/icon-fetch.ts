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

/**
 * The icon of the site at `origin` as the PNG the daemon keeps (GUIDES-12), or null: asked once,
 * when the guide is saved, through the public-only fetch, each redirect held to the guide-address
 * rules. A site with no icon, or one that can't be read, leaves the guide with none.
 */
export async function fetchGuideIcon(fetchFn: FetchFn, origin: string): Promise<Buffer | null> {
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
            const bytes = await readCapped(resp, ICON_MAX_FILE_BYTES);
            if (bytes === null) return null;
            const icon = iconFromBytes(bytes);
            if (!icon.ok) log('no icon for %s: %s', new URL(origin).host, icon.problem);
            return icon.ok ? icon.png : null;
        }
    } catch {
        /* the site didn't answer: it has no icon here */
    }
    return null;
}
