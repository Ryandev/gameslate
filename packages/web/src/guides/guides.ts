import { z } from 'zod';

/*
 * A guide as the page knows it (docs/specs/guides.md): the player's own website, kept on the PC
 * and shown beside the game. The page reads the list from the PC and never makes up a guide.
 */

export const GuideSchema = z.object({
    id: z.string(),
    name: z.string(),
    url: z.string(),
    frame: z.enum(['allowed', 'refused', 'unknown']),
    icon: z.boolean(),
});
export type Guide = z.infer<typeof GuideSchema>;

export const GuidesReplySchema = z.object({ guides: z.record(z.string(), z.array(GuideSchema)) });

/** The frame's sandbox (GUIDES-13): the guide's own scripts, storage and forms work; it can't
 * navigate GameSlate's page (no `allow-top-navigation`). */
export const GUIDE_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-forms';

/** A guide tab's page name: `guide:<id>`. */
export type GuidePage = `guide:${string}`;
export const guidePageOf = (id: string): GuidePage => `guide:${id}`;
export const isGuidePage = (page: string): page is GuidePage => page.startsWith('guide:');
export const guideIdOf = (page: GuidePage): string => page.slice('guide:'.length);

/** The tab's letter tile when a site has no icon: the name's first letter. */
export function guideLetter(name: string): string {
    return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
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
