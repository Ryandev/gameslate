import { z } from 'zod';
import { MAX_REDIRECTS, type FrameVerdict } from './frame-check.js';
import { isGuideOrigin, parseGuideUrl } from './guide-url.js';

/*
 * The guides players saved, per game (#29, GUIDES-04..06). Pure, like pin-store.ts: each
 * operation returns the new records, or a reason, so the daemon persists only real changes.
 */

export const MAX_GUIDES_PER_GAME = 12;
export const GUIDE_NAME_MAX_CHARS = 40;
const MAX_GAME_ID_CHARS = 80;

/* the name is drawn as text and read aloud as a label: no markup, no control characters */
const NAME_CHARS = /^[^\p{Cc}<>]+$/u;

/** A saved guide, as kept on disk and sent to the screens. */
export const GuideSchema = z.object({
    /* also a file name (the icon's): a charset a path can't get out of */
    id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
    /** what the tab is called: the player's own words, or the site's name */
    name: z.string().min(1).max(GUIDE_NAME_MAX_CHARS).regex(NAME_CHARS),
    url: z.string().refine(u => parseGuideUrl(u).ok, 'not a guide address'),
    /** what the site said about being framed when the guide was saved (GUIDES-07, 08) */
    frame: z.enum(['allowed', 'refused', 'unknown']).default('unknown'),
    /** the other origins its frame passes through (redirects), for the page's `frame-src` */
    via: z.array(z.string().refine(isGuideOrigin)).max(5).optional(),
    /** whether the PC kept the site's icon (GUIDES-12); the tab shows a letter when not */
    icon: z.boolean().default(false),
});
export type Guide = z.infer<typeof GuideSchema>;
export type Guides = Record<string, Guide[]>;

export type GuideChange =
    { ok: true; guides: Guides; guide: Guide } | { ok: false; problem: string };

/** Adds a guide to a game. The name defaults to the site's host. A URL already saved for the game
 * is refused, never kept twice. `id` is the caller's (the daemon makes one per guide). */
export function addGuide(
    guides: Guides,
    gameId: string,
    input: { name?: string; url: string; frame?: FrameVerdict; icon?: boolean; via?: string[] },
    id: string,
): GuideChange {
    const gid = gameId.trim();
    if (gid.length === 0 || gid.length > MAX_GAME_ID_CHARS)
        return { ok: false, problem: 'the game is not named' };
    const parsed = parseGuideUrl(input.url);
    if (!parsed.ok) return parsed;
    /* the default is the site's host, cut to the limit: a long host is not a name the player typed */
    const name =
        (input.name ?? '').trim() ||
        new URL(parsed.url).hostname.replace(/^www\./, '').slice(0, GUIDE_NAME_MAX_CHARS);
    if (name.length > GUIDE_NAME_MAX_CHARS)
        return { ok: false, problem: `the name is longer than ${GUIDE_NAME_MAX_CHARS} characters` };
    if (!NAME_CHARS.test(name))
        return { ok: false, problem: 'the name has characters a name cannot' };
    const list = guides[gid] ?? [];
    if (list.some(g => g.url === parsed.url))
        return { ok: false, problem: 'that guide is already saved for this game' };
    if (list.length >= MAX_GUIDES_PER_GAME)
        return { ok: false, problem: `a game has at most ${MAX_GUIDES_PER_GAME} guides` };
    const via = (input.via ?? []).filter(isGuideOrigin).slice(0, MAX_REDIRECTS);
    const guide: Guide = {
        id,
        name,
        url: parsed.url,
        frame: input.frame ?? 'unknown',
        ...(via.length > 0 ? { via } : {}),
        icon: input.icon ?? false,
    };
    return { ok: true, guides: { ...guides, [gid]: [...list, guide] }, guide };
}

/** The guides without `guideId`, or null when the game has no such guide. */
export function removeGuide(guides: Guides, gameId: string, guideId: string): Guides | null {
    const gid = gameId.trim();
    const list = guides[gid];
    if (!list?.some(g => g.id === guideId)) return null;
    const { [gid]: _old, ...rest } = guides;
    const left = list.filter(g => g.id !== guideId);
    return left.length === 0 ? rest : { ...rest, [gid]: left };
}

/** Every origin a saved guide is framed from: exactly what the page's `frame-src` allows. */
export function guideFrameOrigins(guides: Guides): string[] {
    const origins = new Set<string>();
    for (const list of Object.values(guides)) {
        for (const g of list) {
            const parsed = parseGuideUrl(g.url);
            if (parsed.ok) origins.add(parsed.origin);
            for (const o of g.via ?? []) if (isGuideOrigin(o)) origins.add(o);
        }
    }
    return [...origins].sort();
}
