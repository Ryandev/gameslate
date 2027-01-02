import { createHash } from 'node:crypto';
import { PRODUCT_NAME } from '../brand.js';

/*
 * The page another device gets over plain http (PAIRING-04, 31..34, 46, docs/specs/pairing.md): the
 * steps to install and trust Mabel's certificate on the device it's opened on, then on to
 * the https app. Everything is in this one answer (its style and script inline, allowed by hash
 * in its own policy), so network http serves nothing else of the app. It holds the core's own
 * text and Mabel's certificate's name: no plugin or game text.
 */

/** Where Mabel's certificate is downloaded (PAIRING-30). */
export const CERTIFICATE_PATH = '/mabel.crt';
/** The small image the page loads from the https address to tell it works (PAIRING-33). */
export const PROBE_PATH = '/tls-probe.png';
/** How often the page tries the https address. */
export const PROBE_EVERY_MS = 2000;
/** How long the page says only "Checking this device…" before it shows the steps, when the
 * first try hasn't answered (PAIRING-46): a `.local` name that doesn't resolve can hang. */
export const CHECK_FOR_MS = 3000;

/*
 * The web app's stock dark theme (`packages/web/src/styles.css`, its first `:root`), so going on
 * into the app doesn't flash from light to dark (PAIRING-46). Copies, as the daemon can't import
 * the web app's CSS: `tests/landing-colours.test.ts` fails when they drift.
 */
export const LANDING_COLOURS = {
    '--app-bg': '#121311',
    '--surface': '#1f201c',
    '--border-strong': '#4d4f45',
    '--ink': '#ecebe4',
    '--muted': '#a7a498',
    '--accent': '#c8a24a',
    '--ink-on-accent': '#160c0a',
} as const;

/*
 * What the page carries from this http address's storage to the https app (PAIRING-06), in the
 * web app's `#carry=` link (`packages/web/src/banners/hostSwitch.ts`). Copies of the web app's names, as
 * the daemon can't import the web app: `tests/landing-carry.test.ts` runs this page's carry into
 * the web app's reader and fails when they drift.
 */
/** The settings that move with the player (hostSwitch.ts's CARRIED_KEYS). */
export const CARRIED_STORAGE_KEYS = [
    'mabel.activePanel',
    'mabel.mapOptions',
    'mabel.inventoryOptions',
    'mabel.missionsOptions',
    'mabel.chatOptions',
] as const;
/** Where the web app keeps the AI settings, key included (ai-settings.ts). */
export const AI_SETTINGS_KEY = 'mabel.llmSettings';
/** Set on this http address once https has loaded here and its settings went with the page:
 * a later carry would put stale settings over what the player set on https since. */
export const CARRY_SENT_KEY = 'mabel.carriedToSecure';
/** The AI types the web app knows (ai-settings.ts's AI_KINDS): an AI value it can't read would
 * make the https app refuse the whole carry, the other settings with it. */
export const CARRIED_AI_KINDS = [
    'anthropic',
    'openai',
    'gemini',
    'openrouter',
    'litellm',
    'local',
    'openai-compatible',
] as const;
/* the providers of the shape saved before 2026-12-12, which never changes again */
const LEGACY_AI_PROVIDERS = ['gemini', 'anthropic', 'openrouter'];

/*
 * The feature test of the web app's `public/browser-check.js` (BROWSER-07), here so a browser too
 * old for the app is told before the certificate steps. A copy, as this page is served alone:
 * `tests/browser-check.test.ts` fails when the two texts differ.
 */
export const FEATURE_CHECK = `var MESSAGE =
    'This browser is too old for ${PRODUCT_NAME}. Update it, or open this page in Chrome, Edge or Safari.';
function missingFeatures() {
    var missing = [];
    function need(name, present) {
        if (!present) missing.push(name);
    }
    var scripts = typeof HTMLScriptElement === 'function' ? HTMLScriptElement.prototype : {};
    need('modules', 'noModule' in scripts);
    need('Promise', typeof Promise === 'function');
    need('fetch', typeof fetch === 'function');
    need('WebSocket', typeof WebSocket === 'function');
    need('Map', typeof Map === 'function');
    need('Set', typeof Set === 'function');
    need('ResizeObserver', typeof ResizeObserver === 'function');
    need('Array.prototype.at', typeof Array.prototype.at === 'function');
    need('Array.prototype.flatMap', typeof Array.prototype.flatMap === 'function');
    need('Object.fromEntries', typeof Object.fromEntries === 'function');
    return missing;
}`;

/* Runs in the head, before the body is read: it hides the steps behind "Checking this device…"
 * (PAIRING-46) before anything is painted, and first arms the timer that shows them again, so a
 * script that fails later still leaves the steps showing. Without it (scripts off, or blocked)
 * nothing is hidden. The steps show when the first try fails or after CHECK_FOR_MS. Going on
 * re-arms the timer, so the steps don't flash in while the next page loads; if the page is still
 * here when it fires, going on failed, so the steps show and the next try or tap may go on again.
 * The tries keep on until the page is left, a loaded one included.
 * Picks the steps for the device (PAIRING-34): iPadOS Safari reports itself as a Mac, so a Mac
 * with a touch screen is an iPad. Then tries the https address every PROBE_EVERY_MS, and goes on
 * once it loads (PAIRING-33). Opened by address (PAIRING-36), each try asks the name's https
 * first and goes there when it loads, else the address's.
 * The settings (PAIRING-06, 24): on opening, the AI key is taken out of this address's storage
 * at once, since it never travels and only waits here to be read. Going on carries the settings
 * in the link's fragment; once the https address has loaded here, going on also deletes the AI
 * settings and marks them carried. Continue tapped before then keeps them for the next try, as
 * the device may turn back at the browser's warning.
 * Plain ES5: it runs on any browser the steps are for. */
const SCRIPT = `(function () {
  'use strict';
  ${FEATURE_CHECK}
  /* too old for Mabel (BROWSER-07): the words replace the steps, and nothing is tried */
  var tooOld = missingFeatures().length > 0;
  var root = document.documentElement;
  var checking = !tooOld;
  var armed = 0;
  function reveal(why) {
    if (!checking) return;
    checking = false;
    root.classList.remove('checking');
    root.setAttribute('data-checked', why);
  }
  function arm() {
    var mine = ++armed;
    setTimeout(function () {
      if (mine !== armed) return;
      reveal('timed out');
      gone = false;
    }, ${CHECK_FOR_MS});
  }
  if (!tooOld) {
    root.classList.add('checking');
    arm();
  }
  var CARRIED = ${JSON.stringify(CARRIED_STORAGE_KEYS)};
  var AI_KEY = ${JSON.stringify(AI_SETTINGS_KEY)};
  var SENT = ${JSON.stringify(CARRY_SENT_KEY)};
  var KINDS = ${JSON.stringify(CARRIED_AI_KINDS)};
  var PROVIDERS = ${JSON.stringify(LEGACY_AI_PROVIDERS)};
  /* storage refused (a browser set to keep nothing) holds nothing to carry or delete */
  function storage() {
    try {
      return localStorage;
    } catch (e) {
      return null;
    }
  }
  /* The AI settings as the carry takes them: the type and model, and whether there was a key,
   * never the key, the address or the limits (the https app sets those again, SETTINGS-27).
   * Null for a value the web app couldn't read. A subscription token isn't a key to type again
   * (SETTINGS-18). */
  function carriedAi(raw) {
    var saved;
    try {
      saved = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (saved === null || typeof saved !== 'object' || typeof saved.model !== 'string') return null;
    var out = { model: saved.model };
    if (KINDS.indexOf(saved.kind) >= 0) out.kind = saved.kind;
    else if (PROVIDERS.indexOf(saved.provider) >= 0) out.provider = saved.provider;
    else return null;
    var key = typeof saved.apiKey === 'string' ? saved.apiKey.replace(/^\\s+|\\s+$/g, '') : '';
    if (key.indexOf('sk-ant-oat') === 0) out.keyNotCarried = 'subscription';
    else if (saved.keyNotCarried === 'subscription' || saved.keyNotCarried === 'moved')
      out.keyNotCarried = saved.keyNotCarried;
    out.hadKey = out.keyNotCarried !== 'subscription' && (key !== '' || saved.hadKey === true);
    return JSON.stringify(out);
  }
  /* what can't be carried can't be read here either: it goes with the key */
  function dropKey(store) {
    var raw = store === null ? null : store.getItem(AI_KEY);
    if (raw === null) return;
    var ai = carriedAi(raw);
    if (ai === null) store.removeItem(AI_KEY);
    else store.setItem(AI_KEY, ai);
  }
  function carryHash(store) {
    if (store === null || store.getItem(SENT) !== null) return '';
    var saved = {};
    var any = false;
    for (var i = 0; i < CARRIED.length; i++) {
      var value = store.getItem(CARRIED[i]);
      if (value !== null) {
        saved[CARRIED[i]] = value;
        any = true;
      }
    }
    var ai = store.getItem(AI_KEY);
    if (ai !== null) {
      saved.ai = ai;
      any = true;
    }
    return any ? '#carry=' + encodeURIComponent(JSON.stringify(saved)) : '';
  }
  /* once at a time: a probe loading after Continue was tapped would replace the carry's
   * navigation */
  var gone = false;
  /* replaced, not pushed: the history keeps no entry holding the fragment's settings */
  function goOn(address, loaded) {
    if (gone) return;
    gone = true;
    var store = storage();
    var hash = carryHash(store);
    document.body.setAttribute('data-state', 'continuing to ' + address);
    arm();
    location.replace(address + hash);
    if (!loaded || store === null) return;
    store.removeItem(AI_KEY);
    if (hash !== '') store.setItem(SENT, '1');
  }
  function tell() {
    var steps = document.querySelector('main');
    var wait = document.querySelector('.check');
    if (steps) steps.hidden = true;
    if (wait) wait.hidden = true;
    var note = document.createElement('p');
    note.setAttribute('role', 'alert');
    note.appendChild(document.createTextNode(MESSAGE));
    document.body.appendChild(note);
  }
  function start() {
    if (tooOld) {
      tell();
      return;
    }
    dropKey(storage());
    var gos = document.querySelectorAll('[data-go]');
    for (var g = 0; g < gos.length; g++) {
      gos[g].addEventListener('click', function (event) {
        event.preventDefault();
        goOn(event.currentTarget.getAttribute('href'), false);
      });
    }
    function deviceKindOf(ua, touchPoints) {
      if (/iPhone|iPad|iPod/.test(ua)) return 'apple';
      if (/Macintosh/.test(ua) && touchPoints > 1) return 'apple';
      if (/Android/.test(ua)) return 'android';
      return 'computer';
    }
    var picks = document.querySelectorAll('[data-pick]');
    function show(kind) {
      document.body.setAttribute('data-device', kind);
      var parts = document.querySelectorAll('[data-for]');
      for (var i = 0; i < parts.length; i++) {
        parts[i].hidden = parts[i].getAttribute('data-for').split(' ').indexOf(kind) < 0;
      }
      for (var p = 0; p < picks.length; p++) {
        picks[p].setAttribute('aria-pressed', String(picks[p].getAttribute('data-pick') === kind));
      }
    }
    var kind = deviceKindOf(navigator.userAgent, navigator.maxTouchPoints || 0);
    show(kind);
    for (var i = 0; i < picks.length; i++) {
      picks[i].addEventListener('click', function (event) {
        show(event.currentTarget.getAttribute('data-pick'));
      });
    }
    var secure = document.body.getAttribute('data-secure');
    var named = document.body.getAttribute('data-named');
    var tries = 0;
    function attempt(address, failed) {
      var image = new Image();
      image.onload = function () {
        goOn(address, true);
        setTimeout(probe, ${PROBE_EVERY_MS});
      };
      image.onerror = failed;
      image.src = address + '${PROBE_PATH.slice(1)}?try=' + tries;
    }
    function probe() {
      tries += 1;
      var wait = function () {
        reveal('failed');
        setTimeout(probe, ${PROBE_EVERY_MS});
      };
      if (named === null) attempt(secure, wait);
      /* https by address never opens on iPadOS (#17's spike): only the name */
      else if (kind === 'apple') attempt(named, wait);
      else
        attempt(named, function () {
          attempt(secure, wait);
        });
    }
    probe();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();`;

const colourVariables = Object.entries(LANDING_COLOURS)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');

/* The steps show unless the script has marked the page as checking (PAIRING-46). */
const STYLE = `
:root { color-scheme: dark; ${colourVariables}
  background: var(--app-bg); color: var(--ink); font-family: system-ui, sans-serif; line-height: 1.5; }
body { margin: 0; padding: 1.5rem 1rem 3rem; }
main { max-width: 36rem; margin: 0 auto; }
a { color: var(--accent); }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.15rem; margin: 2rem 0 0.5rem; }
li { margin-bottom: 0.75rem; }
.continue { display: block; text-align: center; padding: 0.9rem 1rem; margin: 1.25rem 0;
  border-radius: 0.6rem; background: var(--accent); color: var(--ink-on-accent); font-weight: 600;
  text-decoration: none; font-size: 1.1rem; }
.download { display: inline-block; padding: 0.5rem 0.9rem; border-radius: 0.5rem;
  border: 2px solid currentColor; font-weight: 600; text-decoration: none; }
.pick { font-size: 0.95rem; margin-top: 2rem; }
.pick button { font: inherit; padding: 0.5rem 0.6rem; min-height: 44px; border-radius: 0.5rem;
  background: var(--surface); color: var(--ink); border: 1px solid var(--muted); }
.pick button[aria-pressed='true'] { background: var(--accent); color: var(--ink-on-accent);
  border-color: var(--accent); }
.note { color: var(--muted); }
.check { display: none; }
.checking main { display: none; }
.checking .check { display: flex; align-items: center; justify-content: center; gap: 0.75rem;
  min-height: 70vh; margin: 0; font-size: 1.1rem; }
.spinner { width: 1.4rem; height: 1.4rem; border-radius: 50%; border: 3px solid var(--border-strong);
  border-top-color: var(--accent); animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The page's own policy: its one script and style by hash, images from https only (the probe),
 * and nothing else. */
export const LANDING_CSP = [
    "default-src 'none'",
    `script-src ${sha256(SCRIPT)}`,
    `style-src ${sha256(STYLE)}`,
    'img-src https:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');

/* iPhone and iPad: Mabel's certificate is required (PAIRING-31), and how many steps there are
 * is said before the first (FIRSTRUN-09) */
/* beside every Download (PAIRING-21): what trusting the certificate gives away */
const OWN_DEVICES =
    'Install it only on your own devices: a device that has it trusts any site this PC signs for.';

const appleSteps = (name: string, download: string, goOn: string) => `<section data-for="apple">
<p>On iPhone and iPad, install ${PRODUCT_NAME}'s certificate first: Safari won't open the secure app without it. There are 4 short steps.</p>
<ol>
<li>Tap ${download}. When Safari asks to allow a configuration profile download, tap Allow, then Close. ${OWN_DEVICES}</li>
<li>Open Settings and tap Profile Downloaded, near the top. Check it is "${name}" and that Contains lists only a certificate; if it lists anything else, tap Cancel. Tap Install, enter your passcode, tap Install again, then Done.</li>
<li>Go to Settings → General → About → Certificate Trust Settings and turn on "${name}", then tap Continue.</li>
<li>Come back here. The page goes on by itself, or tap "Continue to the secure app".</li>
</ol>
<p>If Safari warns about the certificate, step 3 isn't done yet.</p>
${goOn}
</section>`;

/* Opened by address on an iPhone or iPad (PAIRING-36, 144), as Add a device's QR code opens it:
 * https by address fails on iPadOS even with the certificate trusted (#17's spike), so the steps
 * would lead nowhere here. The link is the landing page's own on the name, and carries nothing. */
const appleByName = (namedHost: string) => {
    const landing = escapeHtml(`http://${namedHost}/`);
    return `<section data-for="apple">
<p>One more tap: iPhone and iPad open ${PRODUCT_NAME} by its name.</p>
<a class="continue" href="${landing}">Continue</a>
<p>It opens ${landing}, which has 4 short steps.</p>
<p>If that doesn't open, check this device is on the same Wi-Fi as the PC and turn off any VPN, then tap Continue again.</p>
</section>`;
};

const ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ESCAPES[c] ?? c);

export interface LandingPageFacts {
    /** Mabel's certificate's name, as the device lists it (`Mabel on chimeraos …`) */
    authorityName: string;
    /** the https app's host and port (`secureAddressFor`) */
    host: string;
    /** its host alone, as Chrome's warning names it */
    hostname: string;
    /** opened by address (PAIRING-36): the one https name's host and port, tried first; else
     * null */
    namedHost: string | null;
}

/** The landing page for one request. */
export function landingPage(facts: LandingPageFacts): string {
    const { authorityName, host, hostname, namedHost } = facts;
    const name = escapeHtml(authorityName);
    const secure = escapeHtml(`https://${host}/`);
    const named = namedHost === null ? '' : ` data-named="${escapeHtml(`https://${namedHost}/`)}"`;
    const download = `<a class="download" href="${CERTIFICATE_PATH}">Download ${PRODUCT_NAME}'s certificate</a>`;
    const goOn = `<a class="continue" data-go href="${secure}">Continue to the secure app</a>`;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${LANDING_COLOURS['--app-bg']}">
<title>Set up this device · ${PRODUCT_NAME}</title>
<style>${STYLE}</style>
<script>${SCRIPT}</script>
</head>
<body data-secure="${secure}"${named} data-state="waiting">
<p class="check" role="status"><span class="spinner" aria-hidden="true"></span>Checking this device…</p>
<main>
<h1>Set up this device</h1>
<p>${PRODUCT_NAME} talks to your devices over a secure connection, so other devices on your Wi-Fi can't read what it sends or install plugins on your PC.</p>

${namedHost === null ? appleSteps(name, download, goOn) : appleByName(namedHost)}

<section data-for="android computer">
${goOn}
<p>Your browser will warn once. In Chrome: "Your connection is not private", then Advanced, then "Proceed to ${escapeHtml(hostname)} (unsafe)".</p>
<h2>Stop the warning coming back</h2>
<p>${PRODUCT_NAME} works without the certificate, but the browser then can't check it's really your PC. ${download}, then install and trust it. ${OWN_DEVICES}</p>
<ul>
<li><strong>Android:</strong> Opening the downloaded file won't work. Android says "must be installed in Settings", because it installs a certificate authority only from the Settings app. Instead, open Settings and search for "CA certificate" (it is under Security, then Encryption &amp; credentials, on most phones), tap Install anyway, and choose the downloaded file.</li>
<li><strong>Windows:</strong> open the downloaded file, choose Install Certificate, then Current User, then "Place all certificates in the following store", Browse, Trusted Root Certification Authorities, then Next, Finish and Yes.</li>
<li><strong>macOS:</strong> open the downloaded file to add it to Keychain Access, double-click "${name}" there, open Trust, set "When using this certificate" to Always Trust, and close it with your password.</li>
</ul>
<p class="note">Firefox keeps its own list: it uses the certificate once its setting security.enterprise_roots.enabled is on (in about:config).</p>
</section>

<p class="note">If nothing happens after "visit this website", come back here: this page goes on as soon as the secure address works.</p>

<p class="pick">Not this device? Show the steps for: <button type="button" data-pick="apple">iPhone or iPad</button> · <button type="button" data-pick="android">Android</button> · <button type="button" data-pick="computer">Computer</button></p>
</main>
</body>
</html>
`;
}
