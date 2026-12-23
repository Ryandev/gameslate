# The page's Content-Security-Policy: Trusted Types

The maintainer approved this on 2026-12-22, from the lead's security suggestions (#231). The
browser refuses raw HTML or a script address set from code, so a script that got into the page
can't turn a string into markup. Safari (the iPad) doesn't enforce Trusted Types yet; Chrome and
Android do, and so does `ui:demo`'s Chromium run.

## The sinks, surveyed 2026-12-23 (#231)

Every way the web app's own code, and the code it ships, could turn a string into HTML or script:

| Sink | In `packages/web/src` | Verdict |
|---|---|---|
| `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `srcdoc` | none outside tests (`floorplan.ts` parses a plugin's SVG with `DOMParser` into a document it never inserts as text, and says it never uses `innerHTML`) | clean |
| `eval`, `new Function`, `setTimeout` with a string | none (tests only: `engineShell.test.tsx`); the CSP already has no `'unsafe-eval'` | clean |
| a `<script>` made from code, `importScripts` | none | clean |
| `new Worker(url)` | `demo/main.tsx` only: the GitHub Pages demo build, which is not served by the daemon and carries no header | outside this header |
| `img.src = …` (`map/mesh-gl.ts`) | an image address, not a Trusted Types sink | clean |
| React DOM (19) | sets text with `textContent`; it uses `innerHTML` only to make a `<script>` or from `dangerouslySetInnerHTML`, and the app renders neither | clean |
| the map's 3D renderer | `mesh-gl.ts` is the app's own WebGL code; there is no Three.js dependency | clean |
| markdown | no markdown library in `packages/web/package.json` | clean |
| `jsqr`, `quickjs-emscripten` (the wasm build) | pure computation; no DOM writes | clean |

So no sink needs a policy: the header names no `trusted-types` list, and every Trusted Types
policy is refused.

## Criteria

- **CSP-01** The page's Content-Security-Policy carries `require-trusted-types-for 'script'`, and
  no `trusted-types` directive: the page makes no policy of its own, so no code can add one.
- **CSP-02** Every tab of every demo game loads, and a player's taps through them run, with the
  header set and no `securitypolicyviolation` event (`ui:demo`, Chromium).
