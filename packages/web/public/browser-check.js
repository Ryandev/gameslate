/*
 * Runs before the app (BROWSER-02): a browser that can't run GameSlate gets words in place of a
 * blank page. Plain ES5, so the browsers it turns away can read it (BROWSER-05); feature tests
 * only, never the browser's name (BROWSER-04). The page's policy allows no inline script and no
 * evaluation, so the words are set through the DOM (BROWSER-06). The block between the two marks
 * is copied into the http landing page's script (BROWSER-07), and a test fails when they differ.
 */
/* global document, HTMLScriptElement */
(function () {
    'use strict';
    /* checks:begin */
    var MESSAGE =
        'This browser is too old for GameSlate. Update it, or open this page in Chrome, Edge or Safari.';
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
    }
    /* checks:end */
    if (missingFeatures().length === 0) return;
    var app = document.getElementById('app');
    if (app) app.setAttribute('hidden', '');
    var note = document.createElement('p');
    note.setAttribute('role', 'alert');
    note.style.cssText =
        'margin:0;padding:2rem 1rem;font:1.1rem/1.5 system-ui,sans-serif;color:#ecebe4;background:#121311;min-height:100vh;box-sizing:border-box';
    note.appendChild(document.createTextNode(MESSAGE));
    document.body.appendChild(note);
})();
