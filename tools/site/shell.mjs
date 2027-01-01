/*
 * What every page of the site shares (docs/specs/site.md): the product's name, the site's addresses,
 * its policy (its own origin only), its head, bar and footer. The front page is at the root and the
 * pages beside it in folders, so a page says how far up the root is.
 */
import { PRODUCT_NAME } from '../brand.mjs';
import { icon } from './icons.mjs';

/** The product's name on every page (SITE-23): the app's own (tools/brand.mjs), so the rename is one
 * line. `MABEL_SITE_NAME` shows the site under another name, for a look before that day. */
export const NAME = process.env.MABEL_SITE_NAME || PRODUCT_NAME;

export const DEMO_PATH = 'demo/';
/** The questions, each opened by its own link (`faq/#<id>`). */
export const FAQ_PATH = 'faq/';
export const WARNING_PATH = 'warning.html';
/** The page for Ship of Harkinian. */
export const SOH_PATH = 'shipofharkinian/';
export const REPO_URL = 'https://github.com/mabelguide/mabelguide';
/** Where the site is published (SITE-57). Its own pages never say it: their links are relative, so the site is
 * the same at a domain's root and below a folder (SITE-58). */
export const SITE_URL = 'https://playwithmabel.com/';
/** What the site says it was made from (SITE-54). */
export const MADE_FROM = 'made-from.json';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const ISSUES_URL = `${REPO_URL}/issues`;
export const REPORT_URL = `${ISSUES_URL}/new?template=bug_report.yml`;
export const LINUX_BY_HAND_URL = `${REPO_URL}/blob/main/docs/install-linux-manual.md`;
export const PRINCIPLES_URL = `${REPO_URL}/blob/main/PRINCIPLES.md`;
/** Where the exact facts behind a short answer are, a heading each. */
const SAFETY_DOC = `${REPO_URL}/blob/main/docs/safety.md`;
export const SAFETY_URL = {
    reads: `${SAFETY_DOC}#what-it-reads`,
    fetches: `${SAFETY_DOC}#what-it-fetches`,
    leaves: `${SAFETY_DOC}#what-else-leaves-your-pc`,
    updates: `${SAFETY_DOC}#how-updates-are-checked`,
};
export const WINDOWS_URL =
    'https://github.com/mabelguide/mabelguide/blob/main/docs/install-windows.md';
export const PLUGIN_GUIDE_URL = `${REPO_URL}/tree/main/packages/sdk#readme`;
export const SOH_REPO_URL = `${REPO_URL}-shipofharkinian`;
export const DISCORD_URL = 'https://discord.gg/nb8NW72Skd';

/* scripts and the demo's frame are the site's own files, and nothing is asked of anyone else */
export const SITE_CSP = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "media-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

export const esc = s =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

/** A link's attributes: one that leaves the site sends no referrer. */
export const to = href =>
    /^https?:/.test(href) ? `href="${esc(href)}" rel="noopener noreferrer"` : `href="${esc(href)}"`;

const iconLink = ([name, label, href]) =>
    `<a ${to(href)} aria-label="${label}" title="${label}">${icon(name)}</a>`;

/* the icons at the top and the foot: the front page's own sections by their place on it */
const barLinks = up => [
    ['discord', 'Discord', DISCORD_URL],
    ['github', 'GitHub', REPO_URL],
    ['install', `Get ${esc(NAME)}`, `${up}#get`],
    ['help', 'Help', `${up}#help`],
    ['report', 'Report a problem', ISSUES_URL],
];
const links = (list, label) => `<nav aria-label="${label}">${list.map(iconLink).join('')}</nav>`;

export const siteHeader = up =>
    `<header class="w"><a class="fb" href="${up || './'}"><img src="${up}icon.svg" alt="" width="28" height="28">${esc(NAME)}</a>${links(barLinks(up), 'Links')}</header>`;

export const siteFooter = up =>
    `<footer><div class="w"><span class="fb"><img src="${up}icon.svg" alt="" width="28" height="28">${esc(NAME)}</span><p>Not made or endorsed by any game’s publisher. Maps are built from your own copy of the game.</p>${links(barLinks(up), 'More links')}</div></footer>`;

/**
 * A whole page. `up` is the way to the site's root ('' there, '../' in a folder); `body` is all of
 * it, header and footer included; `scripts` are the site's own files it runs; `goes` is where a page that
 * only leads on goes by itself (SITE-59).
 */
export function pageShell({
    up,
    title,
    description,
    body,
    scripts = [],
    bodyClass = 'plain',
    goes,
}) {
    return `<!doctype html>
<html lang="en">
<head>
<meta http-equiv="Content-Security-Policy" content="${SITE_CSP}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
${goes ? `<meta http-equiv="refresh" content="0; url=${esc(goes)}">\n` : ''}<meta name="theme-color" content="#f6f7f5">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" type="image/svg+xml" href="${up}icon.svg">
<link rel="stylesheet" href="${up}site.css">
${scripts.map(s => `<script src="${up}${s}" defer></script>\n`).join('')}</head>
<body class="${bodyClass}">
<a class="skip" href="#main">Skip to the page</a>
${body}
</body>
</html>
`;
}

/** A page beside the front page: the bar, one column of text, the footer. */
export const textPage = ({ up, title, description, main, scripts, goes }) =>
    pageShell({
        up,
        title,
        description,
        scripts,
        goes,
        body: `${siteHeader(up)}\n<main id="main" class="w text">\n${main}\n</main>\n${siteFooter(up)}`,
    });
