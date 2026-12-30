/*
 * What every page of the site shares (docs/specs/site.md): its addresses, its policy (DEMO-08's,
 * for these documents too: its own origin only, no script), its head, bar and footer. The front
 * page is at the root and the pages beside it in folders, so a page says how far up the root is.
 */
import { PRODUCT_NAME } from '../brand.mjs';

export const DEMO_PATH = 'demo/';
export const REPO_URL = 'https://github.com/mabelguide/mabelguide';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const INSTALL_URL = `${REPO_URL}#install`;
export const PLUGIN_DOCS_URL = `${REPO_URL}/blob/main/docs/plugin-architecture.md`;
export const SOH_REPO_URL = `${REPO_URL}-shipofharkinian`;

export const SITE_CSP = [
    "default-src 'self'",
    "script-src 'none'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

export const esc = s =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

/**
 * A whole page. `up` is the way to the site's root ('' there, '../' in a folder); `nav` is the
 * bar's links (the first two hidden on a phone); `main` is the page's content.
 */
export function pageShell({ up, title, description, nav, main }) {
    return `<!doctype html>
<html lang="en">
<head>
<meta http-equiv="Content-Security-Policy" content="${SITE_CSP}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#121311">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" type="image/svg+xml" href="${up}icon.svg">
<link rel="stylesheet" href="${up}fonts/fonts.css">
<link rel="stylesheet" href="${up}site.css">
</head>
<body>
<a class="skip" href="#main">Skip to the page</a>
<header class="wrap bar">
<a class="brand" href="${up || './'}"><img src="${up}icon.svg" alt="" width="28" height="28">${PRODUCT_NAME}</a>
<nav aria-label="On this page">${nav}<a href="${REPO_URL}" rel="noopener noreferrer">Source</a></nav>
</header>
<main id="main">
${main}
</main>
<footer class="wrap">
<p>${PRODUCT_NAME} is free software under the GNU GPL, version 3 or later; a plugin may carry any licence. <a href="${REPO_URL}" rel="noopener noreferrer">Source on GitHub</a> · <a href="${RELEASES_URL}" rel="noopener noreferrer">Latest release</a> · <a href="${PLUGIN_DOCS_URL}" rel="noopener noreferrer">Write a plugin</a></p>
<p>The pictures show the app reading Freedoom (BSD): <a href="${up}${DEMO_PATH}licences/COPYING-freedoom.txt">notice</a>, <a href="${up}${DEMO_PATH}licences/freedoom-CREDITS.txt">credits</a>. This page loads nothing from anywhere else and keeps nothing about you.</p>
</footer>
</body>
</html>
`;
}
