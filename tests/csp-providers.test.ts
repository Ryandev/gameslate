import { SVG_TRUSTED_TYPES_POLICY } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { AI_PROVIDER_ORIGINS, STRICT_CSP } from '../packages/daemon/src/http/file-routes.js';
import { AI_KIND_INFO, AI_KINDS } from '../packages/web/src/ai/ai-settings.js';

/* The page's CSP (daemon) and the AI types (web app) agree on where the key may go: a copy that
 * must exist, since the daemon can't import the web app (SETTINGS-29). */

const directive = (name: string): string[] =>
    STRICT_CSP.split(';')
        .map(d => d.trim().split(/\s+/))
        .find(([n]) => n === name)
        ?.slice(1) ?? [];

describe("the web page's Content-Security-Policy", () => {
    it('SETTINGS-29: names the fixed-address AI types as the https origins, and no https: wildcard', () => {
        const fixed = AI_KINDS.filter(k => !AI_KIND_INFO[k].editableAddress).map(
            k => new URL(AI_KIND_INFO[k].defaultAddress('')).origin,
        );
        expect([...AI_PROVIDER_ORIGINS].sort()).toEqual([...new Set(fixed)].sort());
        const connect = directive('connect-src');
        expect(connect).not.toContain('https:');
        expect(connect.filter(s => s.startsWith('https://')).sort()).toEqual(
            [...AI_PROVIDER_ORIGINS].sort(),
        );
        /* http stays open for a server of the player's own on the LAN; it also matches https in a CSP,
         * so an https address of the player's own is refused by the web app (ai-settings), not here */
        expect(connect).toEqual(expect.arrayContaining(["'self'", 'ws:', 'http:']));
    });

    it('SETTINGS-29: loads images, fonts and media from nowhere outside the PC', () => {
        /* an outside host here is a beacon channel: an <img> can carry data in its URL */
        const outside = STRICT_CSP.split(';')
            .map(d => d.trim().split(/\s+/))
            .filter(([n]) => n !== 'connect-src')
            .flatMap(([n, ...sources]) =>
                sources.filter(s => /^(https?|wss?):/.test(s)).map(s => `${n} ${s}`),
            );
        expect(outside).toEqual([]);
    });

    it("CSP-01: refuses raw HTML and script addresses from code, and allows one named policy, the SVG parser's", () => {
        expect(directive('require-trusted-types-for')).toEqual(["'script'"]);
        /* the list names exactly that policy: with no list any script can make a policy, and
         * 'allow-duplicates' would let a second one reuse its name */
        expect(directive('trusted-types')).toEqual([SVG_TRUSTED_TYPES_POLICY]);
    });

    it('SETTINGS-29: runs only its own scripts: no inline script or eval', () => {
        expect(directive('script-src')).toEqual(["'self'"]);
        expect(STRICT_CSP).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'/);
        expect(directive('default-src')).toEqual(["'self'"]);
    });
});
