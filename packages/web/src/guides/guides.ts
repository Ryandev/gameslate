import { z } from 'zod';

/*
 * A guide as the page knows it (docs/specs/guides.md): the player's own website, kept on the PC
 * and shown beside the game. The page reads the list from the PC and never makes up a guide.
 */

/* what the PC sends is checked once here: the id becomes part of a path and a page name, and the
 * address a frame's `src`, so neither is trusted as a bare string */
const isHttpsAddress = (text: string): boolean => {
    try {
        return new URL(text).protocol === 'https:';
    } catch {
        /* Recovered: an unparseable address is not https, so false. */
        return false;
    }
};

export const GuideSchema = z.object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
    name: z.string().max(200),
    url: z.string().refine(isHttpsAddress, 'a guide address is https'),
    frame: z.enum(['allowed', 'refused', 'unknown']),
    icon: z.boolean(),
    /** the other origins its frame passes through (redirects) */
    via: z.array(z.string()).max(5).optional(),
});
export type Guide = z.infer<typeof GuideSchema>;

export const GuidesReplySchema = z.object({
    guides: z.record(z.string(), z.array(GuideSchema)),
    /** the origins the page may frame now; the page itself was served a policy that may be older */
    frameOrigins: z.array(z.string()),
});

/** Whether the page's own policy, served when it loaded, lets this guide be framed: a guide saved
 * since needs a reload first (`served`: the origins the page's first read named). */
export function framedByServedPage(guide: Guide, served: readonly string[]): boolean {
    return [new URL(guide.url).origin, ...(guide.via ?? [])].every(o => served.includes(o));
}

/** The frame's sandbox (GUIDES-13): the guide's own scripts, storage and forms work; it can't
 * navigate GameSlate's page (no `allow-top-navigation`). */
export const GUIDE_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-forms';

/** A guide tab's page name: `guide:<id>`. */
export type GuidePage = `guide:${string}`;
export const guidePageOf = (id: string): GuidePage => `guide:${id}`;
export const isGuidePage = (page: string): page is GuidePage => page.startsWith('guide:');
export const guideIdOf = (page: GuidePage): string => page.slice('guide:'.length);

/** The tab's letter tile when a site has no icon: the name's first letter. */
export function guideLetter(name: string, url: string): string {
    const first =
        Array.from(name.trim())[0] ?? Array.from(new URL(url).host.replace(/^www\./, ''))[0];
    return first?.toUpperCase() ?? '?';
}

/** What a page of a guide's bar shows for the address: the site's name alone, no path. */
export function guideHost(url: string): string {
    return new URL(url).host;
}

/** The icon's address on this PC (GUIDES-12), or null where the site gave none. */
export const guideIconSrc = (guide: Guide): string | null =>
    guide.icon ? `/api/guides/icon/${encodeURIComponent(guide.id)}` : null;

/** Whether the guide opens in the page's frame: a site known to refuse never does (GUIDES-14);
 * one the check couldn't tell is tried, and its tab keeps "Open in browser" in the bar. */
export const opensInFrame = (guide: Guide): boolean => guide.frame !== 'refused';
