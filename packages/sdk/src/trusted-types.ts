/**
 * The one Trusted Types policy the web page makes, named in the page's Content-Security-Policy
 * (`trusted-types gameslate-svg`, the daemon's `contentSecurityPolicy`) and created beside the SVG
 * parser (the web app's `map/svg-document.ts`). Held in one place so the header and the page
 * can't drift: a name the header lacks makes the browser refuse the policy, and so every floor plan
 * (docs/specs/csp.md, CSP-01).
 */
export const SVG_TRUSTED_TYPES_POLICY = 'gameslate-svg';
