import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { SVG_TRUSTED_TYPES_POLICY, guard } from '@mabelguide/sdk';
import type { Route } from './routes.js';
import { isGuideOrigin } from '../guides/guide-url.js';
import {
    ifNoneMatchHas,
    mimeTypeFor,
    fileInside,
    sendFile,
    statOrNull,
    variesByEncoding,
} from './static-files.js';

/* Files the daemon serves: the web app, each game's registry data, and the player's local assets.
 * Every path is resolved under its root by `safeStaticFile`, which refuses one that leaves it,
 * through `..` or through a symlink. */

/** The https origins of the AI types with a fixed address: a copy of their addresses in the web
 * app's ai-settings.ts (the daemon can't import the web app), held equal by
 * tests/csp-providers.test.ts (SETTINGS-29). */
export const AI_PROVIDER_ORIGINS = [
    'https://api.anthropic.com',
    'https://api.openai.com',
    'https://generativelanguage.googleapis.com',
    'https://openrouter.ai',
] as const;

/** The page's CSP: closed to frames except the origins of the guides the player saved (#29,
 * GUIDES-10). Only an https origin on a plain web name gets in (`isGuideOrigin`), so a saved
 * value can't add a directive or a source of its own. */
export function contentSecurityPolicy(frameOrigins: readonly string[] = []): string {
    const frames = frameOrigins.filter(isGuideOrigin);
    return [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self'",
        "img-src 'self' data: blob:",
        "media-src 'self' data: blob:",
        /* the four providers with a fixed address are named (SETTINGS-29); `http:` also matches https in a
         * CSP, so the web app is what refuses an https address of the player's own. http: stays open, and
         * ws:/wss: with it, for a server of the player's own on the LAN (LiteLLM, Ollama, LM Studio,
         * any address: the PC never learns the device's settings), which is plain http there. Since
         * 2026-12-18 only the PC's own page (plain http on loopback) can reach one: the browser lets
         * a phone's https page call no http server (PAIRING-38, docs/specs/pairing.md) */
        `connect-src 'self' ws: wss: http: ${AI_PROVIDER_ORIGINS.join(' ')}`,
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        /* CSP-01: no raw HTML or script address from code, and one named policy, the SVG parser's
         * (docs/specs/csp.md). With no `trusted-types` list any script could make a policy. */
        "require-trusted-types-for 'script'",
        `trusted-types ${SVG_TRUSTED_TYPES_POLICY}`,
        ...(frames.length > 0 ? [`frame-src 'self' ${frames.join(' ')}`] : []),
    ].join('; ');
}

export const STRICT_CSP = contentSecurityPolicy();

/**
 * The CSP on every `/registry/` and `/local-assets/` answer: files a plugin's code or data made,
 * served from the PC's own origin. Opened as a page in their own right (an SVG's address), they
 * run nothing and reach nothing: `sandbox` gives them an origin of their own, and only their
 * own inline styles and pictures draw. Drawn by the app through `<img>` or read by `fetch`,
 * the header doesn't apply. (The 2026-12-19 audit's Low 3: since pairing, a script on the PC's
 * origin could add a device.)
 */
export const PLUGIN_FILES_CSP = [
    'sandbox',
    "default-src 'none'",
    "img-src 'self' data:",
    "style-src 'unsafe-inline'",
].join('; ');

/** Both of those routes' security headers. `same-origin` keeps a page from another site, open in
 * the PC's own browser, from drawing these files and telling from the load which games have maps
 * built (PAIRING-89). The app and the guides are of this origin and still draw. */
const PLUGIN_FILES_HEADERS = {
    'Content-Security-Policy': PLUGIN_FILES_CSP,
    'Cross-Origin-Resource-Policy': 'same-origin',
};

/** A registry file (`games/<gameId>/…`) from the plugin that carries that game, or null. Rooted
 * at that plugin's `registry/`, so a path can't reach another plugin's files. */
export function registryFile(registry: ReadonlyMap<string, string>, rel: string): string | null {
    const gameId = /^games\/([^/?]+)\//.exec(rel)?.[1];
    const root = gameId === undefined ? undefined : registry.get(gameId);
    if (gameId === undefined || root === undefined) return null;
    return safeStaticFile(root, rel);
}

function safeStaticFile(rootDir: string, urlPath: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(urlPath.split('?')[0] ?? '');
    } catch {
        /* Recovered: malformed percent-encoding (e.g. `%E0`) is a 404 (null), not a throw out of the handler */
        return null;
    }
    /* a NUL can't name a file; fs would throw on it */
    if (decoded.includes('\0')) return null;
    const cleanRel = decoded.replace(/^\/+/, '');
    const resolvedRoot = path.resolve(rootDir);
    const candidate = path.resolve(resolvedRoot, cleanRel || 'index.html');
    if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
        return null;
    }
    return fileInside(resolvedRoot, candidate);
}

/** /local-assets/ (when the daemon has a folder for them) and /registry/, any method. */
export function fileRoutes(
    localAssetsDir: string | undefined,
    registry: ReadonlyMap<string, string>,
): Route[] {
    const localAssets: Route[] = localAssetsDir
        ? [
              {
                  path: '/local-assets/',
                  prefix: true,
                  who: 'paired',
                  handle: (req, res, rel) => serveLocalAsset(req, res, localAssetsDir, rel),
              },
          ]
        : [];
    return [
        ...localAssets,
        {
            /* each game's map data, from the plugin that carries it (H11) */
            path: '/registry/',
            prefix: true,
            who: 'paired',
            handle: (req, res, rel) =>
                serveFile(req, res, registryFile(registry, rel), {
                    'Cache-Control': 'no-cache',
                    ...PLUGIN_FILES_HEADERS,
                }),
        },
    ];
}

/** A file under a served root, or 404 when it isn't one (safeStaticFile refuses traversal). */
function serveFile(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string | null,
    headers: Record<string, string>,
): void {
    if (!file) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
    }
    sendFile(req, res, file, headers);
}

/* A file or folder named with a leading dot (the build record, stamps and run times) is the PC's
 * own and is never sent (MAP-656); judged on the decoded path, so `%2E` is no way round it. */
function hiddenName(rel: string): boolean {
    let decoded: string;
    try {
        decoded = decodeURIComponent(rel.split('?')[0] ?? '');
    } catch {
        /* Recovered: malformed percent-encoding names no file; safeStaticFile answers 404 for it */
        return false;
    }
    return hasDotPart(decoded);
}

const hasDotPart = (text: string): boolean =>
    text.split(/[\\/]/).some(part => part.startsWith('.') && part !== '.' && part !== '..');

/* The same rule on the real name of a file that is there: its real path under the real root. */
function hiddenRealName(root: string, file: string): boolean {
    try {
        const real = fs.realpathSync.native(file);
        return hasDotPart(path.relative(fs.realpathSync.native(root), real));
    } catch {
        /* Recovered: a file whose real name cannot be read is not sent */
        return true;
    }
}

/* Maps, icons and renders extracted from the player's own files (never committed). Re-extraction
 * overwrites them under the same URL. */
function serveLocalAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    root: string,
    rel: string,
): void {
    const file = hiddenName(rel) ? null : safeStaticFile(root, rel);
    serveRevalidated(
        req,
        res,
        file !== null && hiddenRealName(root, file) ? null : file,
        PLUGIN_FILES_HEADERS,
    );
}

/** A file whose content can change under the same URL: devices always ask again (a cheap 304 via
 * ETag). */
function serveRevalidated(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string | null,
    headers: Record<string, string>,
): void {
    const st = file === null ? null : statOrNull(file);
    if (file === null || st === null) {
        serveFile(req, res, null, {});
        return;
    }
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    if (ifNoneMatchHas(req.headers['if-none-match'], etag)) {
        res.writeHead(304, {
            'Content-Type': mimeTypeFor(file),
            'Cache-Control': 'no-cache',
            ...headers,
            ETag: etag,
            ...(variesByEncoding(file, st.size) ? { Vary: 'Accept-Encoding' } : {}),
        });
        res.end();
        return;
    }
    serveFile(req, res, file, { 'Cache-Control': 'no-cache', ...headers, ETag: etag });
}

/** What no route takes. The hash-routed SPA serves index.html only at `/`; unknown paths 404.
 * What the build puts in /assets/ is content-hashed, so it caches forever. The files with fixed
 * names (the licences, the fonts, the icons) are asked for again each time, as an update can change
 * them; so is the HTML, which carries the CSP. */
export function serveWebApp(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    webDistDir: string,
    page: { pathname: string; csp?: string; policy?: PagePolicy },
): void {
    const { pathname, csp = STRICT_CSP, policy = 'strict' } = page;
    const isIndex = pathname === '/' || pathname === '/index.html';
    const file = safeStaticFile(webDistDir, isIndex ? 'index.html' : pathname);
    const isHtml = file !== null && path.extname(file).toLowerCase() === '.html';
    if (isHtml) {
        const headers = { 'Cache-Control': 'no-cache', 'Content-Security-Policy': csp };
        if (isIndex) sendPage(req, res, file, { headers, policy });
        else serveFile(req, res, file, headers);
    } else if (file?.startsWith(path.resolve(webDistDir, 'assets') + path.sep)) {
        serveFile(req, res, file, { 'Cache-Control': 'public, max-age=31536000, immutable' });
    } else {
        serveRevalidated(req, res, file, {});
    }
}

/** Which policy a served page got: `strict` (no guide site may be framed: the asker was neither a
 * paired device nor the PC) or `guides` (the saved guides' sites may be). */
export type PagePolicy = 'strict' | 'guides';

/* The page says which policy it got, in a meta tag the core writes (PAIRING-70): a document asked
 * for without the cookie (a cross-site landing from http to https leaves the SameSite=Strict
 * cookie off it) is strict, though the page's own requests then carry the cookie. The page reads
 * the tag and loads itself again once when it finds it is paired on a strict one. */
function sendPage(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string,
    page: { headers: Record<string, string>; policy: PagePolicy },
): void {
    const html = fs.readFileSync(file, 'utf8');
    const at = html.indexOf('<head>');
    guard(at >= 0, `${file} has no <head> to carry the policy marker`);
    const tag = `<meta name="mabel-policy" content="${page.policy}" />`;
    const body = Buffer.from(html.slice(0, at + 6) + tag + html.slice(at + 6), 'utf8');
    res.writeHead(200, {
        'Content-Type': mimeTypeFor(file),
        ...page.headers,
        'Content-Length': String(body.length),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
}
