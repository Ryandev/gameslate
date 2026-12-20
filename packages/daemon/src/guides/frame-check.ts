import type { FetchFn } from '../install/fetch-plugin.js';
import { parseGuideUrl } from './guide-url.js';

/*
 * Whether a site lets itself be shown in a frame (#29, GUIDES-07..09), asked once when a guide is
 * saved. Only a clear answer from the site counts as `refused`: a failure, a bot-protection page
 * (IGN answers curl with 403 and real browsers with the page) or an odd reply is `unknown`, and
 * the tab tries the frame. It never works round a refusal: no proxying, no stripped headers.
 */

export type FrameVerdict = 'allowed' | 'refused' | 'unknown';

export const MAX_REDIRECTS = 5;

/* a frame-ancestors source list that lets an unknown parent in: any host, or any https page */
const OPEN_ANCESTORS = new Set(['*', 'https:', 'http:']);

/** What a response's headers say about being framed by a page on another origin. A CSP's
 * `frame-ancestors` decides when there is one (browsers ignore X-Frame-Options then), else
 * `X-Frame-Options`; neither is `allowed`. */
export function frameVerdictOf(headers: Headers): 'allowed' | 'refused' {
    const csp = headers.get('content-security-policy');
    if (csp !== null) {
        const verdicts: Array<'allowed' | 'refused'> = [];
        /* several policies join with commas; every one of them must let the frame in */
        for (const policy of csp.split(',')) {
            const directive = policy
                .split(';')
                .map(d => d.trim().split(/\s+/))
                .find(([name]) => name?.toLowerCase() === 'frame-ancestors');
            if (!directive) continue;
            const sources = directive.slice(1).map(s => s.toLowerCase());
            verdicts.push(sources.some(s => OPEN_ANCESTORS.has(s)) ? 'allowed' : 'refused');
        }
        if (verdicts.length > 0) return verdicts.includes('refused') ? 'refused' : 'allowed';
    }
    const xfo = headers.get('x-frame-options');
    if (xfo !== null && xfo.split(',').some(v => /^\s*(deny|sameorigin)\s*$/i.test(v)))
        return 'refused';
    return 'allowed';
}

export interface FrameCheck {
    verdict: FrameVerdict;
    /** the origins the frame passes through after the typed address: the browser checks the
     * page's `frame-src` on each redirect, so a guide that redirects (ign.com to www.ign.com)
     * needs them too (GUIDES-07) */
    via: string[];
}

/** Asks the site, following its redirects (each hop held to the guide-address rules). */
export async function checkFraming(fetchFn: FetchFn, url: string): Promise<FrameCheck> {
    const via: string[] = [];
    const typed = new URL(url).origin;
    const done = (verdict: FrameVerdict): FrameCheck => ({ verdict, via });
    let at = url;
    try {
        for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
            const resp = await fetchFn(at);
            await resp.body?.cancel();
            if (resp.status >= 300 && resp.status < 400) {
                const location = resp.headers.get('location');
                if (!location) return done('unknown');
                const next = parseGuideUrl(new URL(location, at).href);
                if (!next.ok) return done('unknown');
                /* the last hop is not followed, so its origin is never framed */
                if (hops === MAX_REDIRECTS) return done('unknown');
                at = next.url;
                if (next.origin !== typed && !via.includes(next.origin)) via.push(next.origin);
                continue;
            }
            return done(
                resp.status >= 200 && resp.status < 300 ? frameVerdictOf(resp.headers) : 'unknown',
            );
        }
    } catch {
        /* Recovered: the site didn't answer: not a refusal */
        return done('unknown');
    }
    return done('unknown');
}
