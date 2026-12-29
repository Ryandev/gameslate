# An old browser, or one with no JavaScript, gets a message, not a blank page

Asked by the maintainer on 2026-12-28 (#899). Until then `packages/web/index.html` held an empty
`#app` and the app's module script, so a browser that couldn't read the bundle, or ran no scripts,
showed an empty page with no reason.

## What breaks the app, and what only looks plainer (decided 2026-12-28, from the code)

- **Needed, tested by feature**: scripts as modules, `Promise`, `fetch`, `WebSocket`, `Map`, `Set`,
  `ResizeObserver`, and the language's `Array.prototype.at`, `Array.prototype.flatMap` and
  `Object.fromEntries` (the app uses them directly; its build target is ES2022, and a browser
  with `at` reads that syntax too, Chrome 92 and Safari 15.4).
- **Not needed**: `:has()`, `color-mix()`, `@container` and `dvh` units. A browser without one
  shows a plainer page, not a broken one, so the check never turns it away for them.
- The check never reads the browser's name: an untested Firefox opens if it has the features.

## Criteria

- **BROWSER-01** The app's page has a `<noscript>` line: GameSlate needs JavaScript; turn it on in
  the browser's settings.
- **BROWSER-02** The app's page loads `/browser-check.js` as a plain classic script of its own,
  before the app's module script. The page holds no inline script.
- **BROWSER-03** With any one of the needed features taken away, the check puts full-page words in
  place of the app: "This browser is too old for GameSlate. Update it, or open this page in
  Chrome, Edge or Safari."
- **BROWSER-04** With every needed feature present the check changes nothing on the page, and it
  never reads the browser's name (`userAgent`, `vendor`, `userAgentData`).
- **BROWSER-05** The check's file holds nothing newer than ES5, so the browsers it turns away
  can read it.
- **BROWSER-06** What the check writes is set through the DOM (no `innerHTML`, no evaluation, no
  inline script), is announced to a screen reader (`role="alert"`), and the page's empty app
  element is hidden so the message is all there is.
- **BROWSER-07** The http page a device opens first ("Set up this device") runs the same feature
  test, before the certificate steps, and says the same words in place of them. Its copy of the
  test is the same text as the check's (a test fails when they drift).
- **BROWSER-08** The website says: "Chrome, Edge or Safari, in a version from the last two
  years. Firefox may work, but we haven't tested it."
- **BROWSER-09** What the app calls exists in every browser the check lets in (Safari 15.4 and
  up): `packages/web/src/polyfills.ts`, loaded first by every entry point, adds `URL.canParse` and
  `AbortSignal.timeout` where they're missing and never replaces a browser's own. Lint refuses a
  newer static call (`Object.groupBy`, `Promise.withResolvers` and the like) in the web app. With
  `URL.canParse` missing, Settings → Chat AI still lists the models and its Test still answers on a
  secure page. _(the maintainer, 2026-12-29: Test said "URL.canParse is not a function" and the
  model had no list; "wheres your polyfills?")_
- **BROWSER-10** (#1091) No file the browser reads holds a regular expression lookbehind (`(?<=` or
  `(?<!`), in a literal or in a `new RegExp` string: the web app and the sdk files it imports.
  Safari reads lookbehind only from 16.4 and a literal it can't read blanks the whole page, yet the
  check lets Safari 15.4 in; no polyfill adds syntax and the build target (ES2022) can't lower it.
  `tests/no-lookbehind.test.ts` scans the tracked and new files, and its own temporary repo shows
  it finds one.
- **BROWSER-11** (#1091) The three that had one, the Map card's cut after whole sentences, the sdk's
  `namesMatcher` and the key names' `splitOnNames`, split and match as they did: a name at the
  start, at the end, after punctuation, never inside a word (a letter or digit, accented too, on
  either side).
