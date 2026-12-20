import { privateHostProblem } from '../install/public-host.js';

/*
 * A guide URL the player saves (#29, GUIDES-01..03). It is shown in a frame on the player's own
 * screens and fetched by the PC (a header check, an icon), so it is held to what a stranger's
 * page may be: https, a public name, nothing that carries a login or a script.
 */

export const GUIDE_URL_MAX_CHARS = 2048;

/* A plain web name: letters, digits and hyphens in dot-separated labels (an address's `new URL`
 * writes it lowercase, and punycode for non-ASCII). `new URL` also accepts `;`, `,` and `*` in a
 * host, and a host goes into the page's CSP: `https://a.com;sandbox/` made every page sandboxed
 * and `https://*.com/` a wildcard frame source (the #49 review). A public IPv4 address passes. */
const PLAIN_HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Whether `origin` is exactly an https origin on a plain name, the only form a page's
 * `frame-src` is ever given (GUIDES-06). */
export function isGuideOrigin(origin: string): boolean {
    try {
        const url = new URL(origin);
        return (
            url.origin === origin &&
            url.protocol === 'https:' &&
            url.port === '' &&
            PLAIN_HOST.test(url.hostname)
        );
    } catch {
        /* Recovered: an unparseable address is not an allowed guide address, so false */
        return false;
    }
}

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
        /* Recovered: an unparseable address is refused with a problem the player can read */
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
    if (!PLAIN_HOST.test(url.hostname))
        return { ok: false, problem: 'a guide address is a plain web name' };
    url.hash = '';
    return { ok: true, url: url.href, origin: url.origin };
}
