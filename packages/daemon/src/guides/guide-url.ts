import { privateHostProblem } from '../install/public-host.js';

/*
 * A guide URL the player saves (#29, GUIDES-01..03). It is shown in a frame on the player's own
 * screens and fetched by the PC (a header check, an icon), so it is held to what a stranger's
 * page may be: https, a public name, nothing that carries a login or a script.
 */

export const GUIDE_URL_MAX_CHARS = 2048;

export type GuideUrlResult =
    { ok: true; url: string; origin: string } | { ok: false; problem: string };

/** The URL as it is kept (no fragment, no default port) and its origin, or why it isn't one. */
export function parseGuideUrl(raw: string): GuideUrlResult {
    const text = raw.trim();
    if (text.length === 0) return { ok: false, problem: 'the address is empty' };
    if (text.length > GUIDE_URL_MAX_CHARS)
        return {
            ok: false,
            problem: `the address is longer than ${GUIDE_URL_MAX_CHARS} characters`,
        };
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        return { ok: false, problem: "that isn't a web address" };
    }
    /* GameSlate is served over https, which a browser won't let frame plain http */
    if (url.protocol !== 'https:')
        return { ok: false, problem: 'a guide address starts with https://' };
    if (url.username !== '' || url.password !== '')
        return { ok: false, problem: "a guide address can't carry a user name or password" };
    if (url.port !== '') return { ok: false, problem: 'a guide address uses the usual https port' };
    const local = privateHostProblem(url.hostname);
    if (local !== null) return { ok: false, problem: `${local}: a guide is on the internet` };
    url.hash = '';
    return { ok: true, url: url.href, origin: url.origin };
}
