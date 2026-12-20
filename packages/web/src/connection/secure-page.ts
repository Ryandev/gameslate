import { guard } from '@gameslate/sdk';
/* The page's origin, and what a secure (https) page can't reach (PAIRING-38,
 * docs/specs/pairing.md). */
import { AI_KIND_INFO, type AiEndpoint } from '../ai/ai-settings.js';

/* PAIRING-38: a secure (https) page can't call a plain-http server, and nothing relays (the
 * maintainer, 2026-12-18); https isn't offered instead, as SETTINGS-29 refuses it for a server of
 * the player's own */
const INSECURE_SERVER_MESSAGE =
    "This device opens GameSlate securely (https), so it can't reach an AI server at an http:// address. Chat with this server from GameSlate in the PC's own browser.";

/* the device's own loopback, which a browser counts as secure from an https page
 * (w3c.github.io/webappsec-secure-contexts, "potentially trustworthy") */
const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

/** PAIRING-38: why an https page can't send to `url` (a browser blocks plain http from it as
 * mixed content), in the player's words; null when it can, when the page is plain http, or when
 * `url` isn't an address at all (keyDestinationProblem refuses that). */
export function mixedContentProblem(url: string, pageOrigin: string): string | null {
    if (!pageOrigin.startsWith('https:') || !URL.canParse(url.trim())) return null;
    const { protocol, hostname } = new URL(url.trim());
    return protocol === 'http:' && !LOOPBACK_HOST.test(hostname) ? INSECURE_SERVER_MESSAGE : null;
}

/** PAIRING-38: throws, in the player's words, when this page can't send to `url`. */
export function throwIfUnreachable(url: string, pageOrigin: string): void {
    const problem = mixedContentProblem(url, pageOrigin);
    guard(!problem, () => `${problem}`);
}

/* the page's origin, the gaming PC's; a test outside a browser has no page, so no origin to match */
export const pageOriginNow = (): string => (typeof location === 'undefined' ? '' : location.origin);

export const hostOfOrigin = (origin: string): string => (origin ? new URL(origin).hostname : '');

/** PAIRING-38: why Settings → Chat AI's saved address can't be reached from this page, in the
 * player's words; null when it can. */
export function insecureServerProblem(
    e: Pick<AiEndpoint, 'kind' | 'baseUrl'>,
    pageOrigin: string = pageOriginNow(),
): string | null {
    return AI_KIND_INFO[e.kind].editableAddress ? mixedContentProblem(e.baseUrl, pageOrigin) : null;
}
