# The page's Content-Security-Policy: Trusted Types

The maintainer approved this on 2026-12-22, from the lead's security suggestions (#231). The
browser refuses raw HTML or a script address set from code, so a script that got into the page
can't turn a string into markup. Safari (the iPad) doesn't enforce Trusted Types yet; Chrome and
Android do, and so does `ui:demo`'s Chromium run.

## The sinks, surveyed 2026-12-23 (#231)

Every way the web app's own code, and the code it ships, could turn a string into HTML or script:

| Sink | In `packages/web/src` | Verdict |
|---|---|---|
| `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `srcdoc` | none outside tests | clean |
| `DOMParser.parseFromString` | `map/svg-document.ts`, for a floor plan's SVG (`floorplan.ts`). A sink for every type, XML too: Chrome and Android throw "This document requires 'TrustedHTML'" on a string (found in review, 2026-12-23, in Chromium 153). The first survey called it clean. | the one policy, `gameslate-svg` (CSP-03) |
| `eval`, `new Function`, `setTimeout` with a string | none (tests only: `engineShell.test.tsx`); the CSP already has no `'unsafe-eval'` | clean |
| a `<script>` made from code, `importScripts` | none | clean |
| `new Worker(url)` | `demo/main.tsx` only: the GitHub Pages demo build, which is not served by the daemon and carries no header | outside this header |
| `img.src = …` (`map/mesh-gl.ts`) | an image address, not a Trusted Types sink | clean |
| React DOM (19) | sets text with `textContent`; it uses `innerHTML` only to make a `<script>` or from `dangerouslySetInnerHTML`, and the app renders neither | clean |
| the map's 3D renderer | `mesh-gl.ts` is the app's own WebGL code; there is no Three.js dependency | clean |
| markdown | no markdown library in `packages/web/package.json` | clean |
| `jsqr`, `quickjs-emscripten` (the wasm build) | pure computation; no DOM writes | clean |

The first pass read the source only. What the built bundle holds, libraries included, is proved
by the `ui:demo` run (CSP-02) in place of a read of the minified files: Chromium enforces the
header, and a sink a library reaches during any demo game's tabs and taps is a
`securitypolicyviolation`, which fails the run. The run draws a floor plan from an SVG in
every game with a map (Doom's, Ship of Harkinian's and 2Ship2Harkinian's hand-made fixtures under
`tools/fixtures`), and `ui-check-csp.mjs` fails a map that drew no vector shapes, so a parser the
header refuses can't fall back to the plain image unseen. A code path the demo never opens is
not covered by it.

So one sink needs a policy, the SVG parser's: the header lists `gameslate-svg` and nothing else
in `trusted-types`, so the browser refuses every other policy, and a second one under that name.

## Criteria

- **CSP-01** The page's Content-Security-Policy carries `require-trusted-types-for 'script'` and
  `trusted-types gameslate-svg`, and nothing else in that list (no `'allow-duplicates'`, no
  `'none'`): the one policy is the SVG parser's, and the browser refuses any other. Without a
  `trusted-types` directive any script can make a policy.
- **CSP-03** A floor plan's SVG is parsed with `DOMParser` from a TrustedHTML made by that one
  policy, created once, whose name is the constant the header uses (`SVG_TRUSTED_TYPES_POLICY`, the
  sdk's); the policy refuses an SVG with a script, event handler or foreignObject. Where the browser
  has no `trustedTypes` (Safari, jsdom) the string is parsed as it is.
- **CSP-02** Every tab of every demo game loads, and a player's taps through them run, with the
  header set and no `securitypolicyviolation` event (`ui:demo`, Chromium).
