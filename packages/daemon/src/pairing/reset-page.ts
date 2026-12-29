import { createHash } from 'node:crypto';
import type http from 'node:http';
import { LANDING_COLOURS } from '../tls/landing-page.js';
import { FACTORY_RESET_DONE, FACTORY_RESET_QUESTION } from './factory-reset-words.js';
import { PRODUCT_NAME } from '../brand.js';

/*
 * The gaming PC's Factory reset page (docs/specs/pairing.md, PAIRING-19, 62; the shortcut keeps
 * its old name, "Reset GameSlate pairing", until it is renamed): the Steam shortcut opens it in GNOME Web on the TV, where the controller sends only what Steam's desktop
 * configuration maps (arrows, Enter, Escape). It asks, as PAIRING-18 does, and resets through the
 * PC's own route (`POST /api/pairing/reset`), so it can do nothing that route doesn't already let
 * the PC do. Everything is in this one answer, its style and script allowed by hash.
 */

/** Where the shortcut opens the page (deploy/gs-reset-pairing). */
export const RESET_PAGE_PATH = '/reset-pairing';

/** What the page says, so its test reads the same words. */
export const RESET_WORDS = {
    question: FACTORY_RESET_QUESTION,
    keep: 'Keep them',
    remove: 'Remove them all',
    nothing:
        'No device is paired, there is no primary device and no pairing code is waiting: there is nothing to reset.',
    kept: 'Nothing changed.',
    removed: FACTORY_RESET_DONE,
    failed: `${PRODUCT_NAME} couldn't be reset. Nothing changed. Try again, or run \`gameslate pairing reset\` over SSH.`,
    /* the request may have reached the PC before the connection dropped */
    unanswered: `${PRODUCT_NAME} didn't answer, so this page can't tell whether it was reset: open it again to see what ${PRODUCT_NAME} holds.`,
    close: 'To close this, press the Steam button and choose Exit Game.',
} as const;

/** How long a press is ignored after the page loads, shows again or the window gains focus. */
export const SETTLE_MS = 500;

/** How long the page that has reset GameSlate stays readable before it loads GameSlate's own page
 * (PAIRING-65): nothing on the gaming PC's TV would load it otherwise, so nothing would claim
 * as the PC, and the first device on the network to load it would. */
export const HOME_MS = 8000;

/* The controller (PAIRING-68): Steam may give the page gamepad buttons and no keys. The D-pad or
 * left stick moves between the buttons, A presses the one in focus, B keeps. A button held when
 * the page loads, shows again or gains focus does nothing until it is let go (the A that launched
 * the shortcut), as does a pad the browser lists late (it may list none for a while, and an empty
 * list is not a let-go), and nothing is read unless the page is visible and has the focus. B wins
 * over A, and an A in the frame that moved the focus is dropped: the ring is drawn before a press. */
/* "Keep them" has the focus from the start, so a stray press keeps them. Left and Up go to
 * Keep, Right and Down to Remove; Escape keeps. A press in the first half second after the page
 * loads, shows again (back/forward cache, a hidden tab) or the window gains focus is ignored, so a page that opened this one can't time a click
 * onto "Remove them all". Once answered, the buttons go and the page says what happened,
 * through textContent only. */
const SCRIPT = `(() => {
const W = ${JSON.stringify({ ...RESET_WORDS, settleMs: SETTLE_MS, homeMs: HOME_MS })};
const keep = document.getElementById('keep');
const remove = document.getElementById('remove');
const said = document.getElementById('said');
const opened = document.getElementById('opened');
const home = document.getElementById('home');
let answered = false;
let readyAt = performance.now() + W.settleMs;
let padHeld = true;
const unsettle = () => { readyAt = performance.now() + W.settleMs; padHeld = true; };
addEventListener('focus', unsettle);
addEventListener('pageshow', unsettle);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') unsettle(); });
const settled = () => performance.now() >= readyAt;
function finish(text) {
  answered = true;
  document.getElementById('ask').hidden = true;
  said.textContent = text + ' ' + W.close;
}
if (keep && remove) {
  keep.focus();
  keep.addEventListener('click', () => { if (settled() && !answered) finish(W.kept); });
  remove.addEventListener('click', () => {
    if (answered || !settled()) return;
    answered = true;
    keep.disabled = true;
    remove.disabled = true;
    fetch('/api/pairing/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(res => {
        finish(res.ok ? W.removed : W.failed);
        if (res.ok) {
          opened.hidden = false;
          home.hidden = false;
          setTimeout(() => home.querySelector('a').click(), W.homeMs);
        }
      }, () => finish(W.unanswered));
  });
  let last = { a: false, b: false, dir: 0 };
  const known = new Set();
  const poll = () => {
    if (answered) return;
    requestAnimationFrame(poll);
    if (document.visibilityState !== 'visible' || !document.hasFocus() || typeof navigator.getGamepads !== 'function') return;
    let a = false, b = false, dir = 0, fresh = false;
    navigator.getGamepads().forEach((pad, slot) => {
      if (!pad) { known.delete(slot); return; }
      if (!known.has(slot)) { known.add(slot); fresh = true; }
      const on = i => pad.buttons[i] !== undefined && pad.buttons[i].pressed;
      const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
      const stick = Math.abs(x) >= Math.abs(y) ? x : y;
      a = a || on(0);
      b = b || on(1);
      if (on(12) || on(14) || stick < -0.5) dir = -1;
      else if (on(13) || on(15) || stick > 0.5) dir = 1;
    });
    const touching = a || b || dir !== 0;
    if (fresh && touching) padHeld = true;
    if (padHeld) { if (!touching) padHeld = false; }
    else if (settled()) {
      const moved = dir !== 0 && dir !== last.dir;
      if (moved) (dir < 0 ? keep : remove).focus();
      if (b && !last.b) finish(W.kept);
      else if (a && !last.a && !moved) (document.activeElement === remove ? remove : keep).click();
    }
    last = { a, b, dir };
  };
  requestAnimationFrame(poll);
  addEventListener('keydown', e => {
    if (answered || !settled()) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { keep.focus(); e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { remove.focus(); e.preventDefault(); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(W.kept); }
  });
}
})();
`;

const colourVariables = Object.entries(LANDING_COLOURS)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');

/* read from across a room: large type, and a focus ring that can't be missed */
const STYLE = `
:root { color-scheme: dark; ${colourVariables}
  background: var(--app-bg); color: var(--ink); font-family: system-ui, sans-serif; line-height: 1.5; }
body { margin: 0; padding: 3rem 2rem; font-size: 1.6rem; }
main { max-width: 44rem; margin: 0 auto; }
h1 { font-size: 2.2rem; margin: 0 0 1rem; }
.row { display: flex; gap: 1.5rem; margin-top: 2rem; }
button { font: inherit; font-weight: 600; padding: 0.8rem 1.6rem; min-height: 3.5rem; border-radius: 0.6rem;
  background: var(--surface); color: var(--ink); border: 2px solid var(--muted); }
button:focus { outline: 4px solid var(--accent); outline-offset: 4px; }
.note { color: var(--muted); }
`;

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The page's own policy: its one script and style by hash, requests to its own origin only
 * (the reset route), and nothing else. */
export const RESET_PAGE_CSP = [
    "default-src 'none'",
    `script-src ${sha256(SCRIPT)}`,
    `style-src ${sha256(STYLE)}`,
    "connect-src 'self'",
    "img-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');

const escapeHtml = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What GameSlate holds: paired devices (the primary one among them), codes waiting, and whether
 * the PC's own browser is the primary device (which no device's record shows). */
export interface Held {
    devices: number;
    pending: number;
    pcIsMain: boolean;
}

/** What pairing holds, leaving out a part that is none. */
function heldSentence(devices: number, pending: number, pcIsMain: boolean): string {
    const parts = [
        ...(pcIsMain ? ["This PC's own browser is the primary device"] : []),
        ...(devices > 0 ? [`${plural(devices, 'device is', 'devices are')} paired`] : []),
        ...(pending > 0
            ? [`${plural(pending, 'pairing code is', 'pairing codes are')} waiting`]
            : []),
    ];
    return `${parts.join(', and ')}.`;
}

/** The page, for what pairing holds now: with nothing to reset it asks nothing. */
export function resetPage(held: Held, printed: string): string {
    const { devices, pending, pcIsMain } = held;
    const body =
        devices + pending === 0 && !pcIsMain
            ? `<p>${RESET_WORDS.nothing}</p>
<p class="note">${RESET_WORDS.close}</p>`
            : `<div id="ask">
<p>${RESET_WORDS.question} ${heldSentence(devices, pending, pcIsMain)}</p>
<div class="row">
<button type="button" id="keep" autofocus>${RESET_WORDS.keep}</button>
<button type="button" id="remove">${RESET_WORDS.remove}</button>
</div>
</div>
<p id="said" role="status"></p>
<p id="opened" hidden>${escapeHtml(printed)}</p>
<p id="home" hidden><a href="/">Open ${PRODUCT_NAME} here</a></p>`;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Factory reset ${PRODUCT_NAME}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Factory reset ${PRODUCT_NAME}</h1>
${body}
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/** Answers the page (the route's `who: 'pc'` has let only the PC this far). */
export function serveResetPage(res: http.ServerResponse, held: Held, printed: string): void {
    res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': RESET_PAGE_CSP,
        /* a page that opened this one keeps no handle on it */
        'Cross-Origin-Opener-Policy': 'same-origin',
    });
    res.end(resetPage(held, printed));
}
