import { createHash } from 'node:crypto';

/*
 * The page another device gets over plain http (PAIRING-04, 31..34, docs/specs/pairing.md): the
 * steps to install and trust GameSlate's certificate on the device it's opened on, then on to
 * the https app. Everything is in this one answer (its style and script inline, allowed by hash
 * in its own policy), so network http serves nothing else of the app. It holds the core's own
 * text and GameSlate's certificate's name: no plugin or game text.
 */

/** Where GameSlate's certificate is downloaded (PAIRING-30). */
export const CERTIFICATE_PATH = '/gameslate.crt';
/** The small image the page loads from the https address to tell it works (PAIRING-33). */
export const PROBE_PATH = '/tls-probe.png';
/** How often the page tries the https address. */
export const PROBE_EVERY_MS = 2000;

/* Picks the steps for the device (PAIRING-34): iPadOS Safari reports itself as a Mac, so a Mac
 * with a touch screen is an iPad. Then tries the https address every PROBE_EVERY_MS, and goes on
 * once it loads (PAIRING-33). Opened by address (PAIRING-36), each try asks the name's https
 * first and goes there when it loads, else the address's. Plain ES5: it runs on any browser the
 * steps are for. */
const SCRIPT = `(function () {
  'use strict';
  function deviceKindOf(ua, touchPoints) {
    if (/iPhone|iPad|iPod/.test(ua)) return 'apple';
    if (/Macintosh/.test(ua) && touchPoints > 1) return 'apple';
    if (/Android/.test(ua)) return 'android';
    return 'computer';
  }
  function show(kind) {
    document.body.setAttribute('data-device', kind);
    var parts = document.querySelectorAll('[data-for]');
    for (var i = 0; i < parts.length; i++) {
      parts[i].hidden = parts[i].getAttribute('data-for').split(' ').indexOf(kind) < 0;
    }
  }
  var kind = deviceKindOf(navigator.userAgent, navigator.maxTouchPoints || 0);
  show(kind);
  var picks = document.querySelectorAll('[data-pick]');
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
      document.body.setAttribute('data-state', 'continuing to ' + address);
      location.replace(address);
    };
    image.onerror = failed;
    image.src = address + '${PROBE_PATH.slice(1)}?try=' + tries;
  }
  function probe() {
    tries += 1;
    var wait = function () {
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
})();`;

const STYLE = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; }
body { margin: 0; padding: 1.5rem 1rem 3rem; }
main { max-width: 36rem; margin: 0 auto; }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.15rem; margin: 2rem 0 0.5rem; }
li { margin-bottom: 0.75rem; }
.continue { display: block; text-align: center; padding: 0.9rem 1rem; margin: 1.25rem 0;
  border-radius: 0.6rem; background: #1d5fd1; color: #fff; font-weight: 600;
  text-decoration: none; font-size: 1.1rem; }
.download { display: inline-block; padding: 0.5rem 0.9rem; border-radius: 0.5rem;
  border: 2px solid currentColor; font-weight: 600; }
.pick { font-size: 0.95rem; margin-top: 2rem; }
.pick button { font: inherit; padding: 0.5rem 0.6rem; min-height: 44px; }
.note { opacity: 0.85; }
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

/* iPhone and iPad: GameSlate's certificate is required (PAIRING-31) */
const appleSteps = (name: string, download: string, goOn: string) => `<section data-for="apple">
<p>On iPhone and iPad, install GameSlate's certificate first: Safari won't open the secure app without it.</p>
<ol>
<li>Tap ${download}. When Safari asks to allow a configuration profile download, tap Allow, then Close.</li>
<li>Open Settings and tap Profile Downloaded, near the top. Check it is "${name}" and that Contains lists only a certificate; if it lists anything else, tap Cancel. Tap Install, enter your passcode, tap Install again, then Done.</li>
<li>Go to Settings → General → About → Certificate Trust Settings and turn on "${name}", then tap Continue.</li>
<li>Come back here. The page goes on by itself, or tap "Continue to the secure app".</li>
</ol>
<p>If Safari warns about the certificate, step 3 isn't done yet.</p>
${goOn}
</section>`;

/* Opened by address on an iPhone or iPad (PAIRING-36): https by address fails on iPadOS even
 * with the certificate trusted (#17's spike), so the steps would lead nowhere. */
const appleByName = (namedHost: string) => {
    const landing = escapeHtml(`http://${namedHost}/`);
    return `<section data-for="apple">
<p>On iPhone and iPad, GameSlate works only by its name: open <a class="continue" href="${landing}">${landing}</a></p>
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
    /** GameSlate's certificate's name, as the device lists it (`GameSlate on chimeraos …`) */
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
    const download = `<a class="download" href="${CERTIFICATE_PATH}">Download GameSlate's certificate</a>`;
    const goOn = `<a class="continue" href="${secure}">Continue to the secure app</a>`;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Set up this device · GameSlate</title>
<style>${STYLE}</style>
</head>
<body data-secure="${secure}"${named} data-state="waiting">
<main>
<h1>Set up this device</h1>
<p>GameSlate talks to your devices over a secure connection, so other devices on your Wi-Fi can't read what it sends or install plugins on your PC.</p>

${namedHost === null ? appleSteps(name, download, goOn) : appleByName(namedHost)}

<section data-for="android computer">
${goOn}
<p>Your browser will warn once. In Chrome: "Your connection is not private", then Advanced, then "Proceed to ${escapeHtml(hostname)} (unsafe)".</p>
<h2>Stop the warning coming back</h2>
<p>${download}, then install and trust it:</p>
<ul>
<li><strong>Android:</strong> open Settings and search for "CA certificate" (it is under Security, then Encryption &amp; credentials, on most phones), tap Install anyway, and choose the downloaded file.</li>
<li><strong>Windows:</strong> open the downloaded file, choose Install Certificate, then Current User, then "Place all certificates in the following store", Browse, Trusted Root Certification Authorities, then Next, Finish and Yes.</li>
<li><strong>macOS:</strong> open the downloaded file to add it to Keychain Access, double-click "${name}" there, open Trust, set "When using this certificate" to Always Trust, and close it with your password.</li>
</ul>
<p class="note">Firefox keeps its own list: it uses the certificate once its setting security.enterprise_roots.enabled is on (in about:config).</p>
</section>

<p class="note">If nothing happens after "visit this website", come back here: this page goes on as soon as the secure address works.</p>

<p class="pick">Not this device? Show the steps for: <button type="button" data-pick="apple">iPhone or iPad</button> · <button type="button" data-pick="android">Android</button> · <button type="button" data-pick="computer">Computer</button></p>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
