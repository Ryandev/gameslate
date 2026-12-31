/*
 * The page about the certificate warning, `warning.html` (docs/specs/site.md, SITE-27): what to press,
 * why it comes, when to stop, how to undo it. Its steps follow the daemon's own page for a new device
 * (packages/daemon/src/tls/landing-page.ts), whose words a test holds them to.
 */
import { NAME, esc, textPage } from './shell.mjs';

const n = esc(NAME);

/** What each kind of device is told to press, step by step; the bold words are what it shows. */
export const PRESS = {
    android: [
        'Scan the code on your PC. A page opens in Chrome.',
        'Tap <strong>Continue to the secure app</strong>.',
        'Chrome says “Your connection is not private”. Tap <strong>Advanced</strong>.',
        `Tap <strong>Proceed</strong>. ${n} opens.`,
    ],
    apple: [
        'Scan the code on your PC. A page opens in Safari. If it says “One more tap”, tap <strong>Continue</strong>.',
        `Tap <strong>Download ${n}’s certificate</strong>, then <strong>Allow</strong>, then <strong>Close</strong>.`,
        `Open the Settings app. Near the top, tap <strong>Profile Downloaded</strong>. Check that the name starts with “${n} on”. Tap <strong>Install</strong> and type your passcode. Tap <strong>Install</strong> again, then <strong>Done</strong>.`,
        `Still in Settings, tap <strong>General</strong>, <strong>About</strong>, then <strong>Certificate Trust Settings</strong>. Turn on ${n}, and tap <strong>Continue</strong>.`,
    ],
};
const steps = list => `<ol>${list.map(s => `<li>${s}</li>`).join('')}</ol>`;
const NEXT = `${n} then says <strong>Pair this device</strong>. On your PC, press <strong>Add a device</strong>, and type the eight digits it shows into your phone.`;

export function renderWarningPage() {
    return textPage({
        up: './',
        title: `Why your phone shows a warning · ${NAME}`,
        description: `What to press when your phone says ${NAME} isn’t safe, and why it says so.`,
        main: `<h1>Why your phone shows a warning</h1>
<div class="short"><p><strong>The short answer:</strong> it’s fine to go on, as long as you’re at home, on your own Wi-Fi, and you got there by scanning the code on your own PC.</p></div>
<h2>What to press on Android</h2>${steps(PRESS.android)}
<h2>What to press on iPhone and iPad</h2><p>Apple doesn’t let you skip the warning, so your phone has to learn to trust your PC first. You do this once.</p>${steps(PRESS.apple)}<p>Go back to the page in Safari and tap <strong>Continue to the secure app</strong>. ${n} opens.</p>
<h2>What comes next?</h2><p>${NEXT}</p>
<h2>Why does it happen?</h2><p>A normal website has a certificate. It’s like an ID card, given out by a company your phone already knows.</p><p>${n} isn’t a website on the internet. It runs on your own PC, in your home, so your PC makes its own ID card. Your phone hasn’t seen it before, so it warns you.</p><p>The warning means “I don’t know who this is”. It doesn’t mean your phone found something bad.</p>
<h2>Is it still private?</h2><p>What ${n} sends between your PC and your phone is scrambled, and it stays on your Wi-Fi. The part of the certificate that has to be kept secret never leaves your PC.</p>
<h2>When should I stop?</h2><ul><li>You didn’t scan the code on your own PC.</li><li>You’re on Wi-Fi you share with strangers, like in a hotel or a café.</li><li>You see this warning on a shop, a bank or any other website. This page is only about ${n}.</li></ul>
<h2>Can I undo it?</h2><p>Yes. On iPhone and iPad, open Settings, then General, then VPN &amp; Device Management. Tap ${n}, then <strong>Remove Profile</strong>. On Android there’s nothing to undo unless you chose to install the certificate.</p>
<p><a class="btn" href="./#help">Back to help</a></p>`,
    });
}
