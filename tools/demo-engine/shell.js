/*
 * Part of GameSlate's demo page (MIT, docs/specs/demo-page.md). It runs beside the engine, which
 * is GPL-2.0-or-later (see the source offer, licences/SOURCE-OFFER.txt).
 *
 * The engine's page: loads the game's WAD from the site (../game/), starts the engine and tells
 * the page around it how many game tics ran in the last second (the sign it runs, DEMO-32) and
 * whether it has the keyboard. Nothing else leaves it.
 */
/* The engine's library asks the browser to lock the pointer when a click lands on the game. A lock
 * sends the next click to this frame, not to the page, so the page could not take the keyboard
 * back with a click outside (DEMO-31). The game is played with the keyboard and the buttons, not
 * a mouse, so the request is answered with nothing. */
window.Element.prototype.requestPointerLock = function () {};
var statusLine = document.getElementById('status');

/*
 * The game's sound (#86): off until the page's Sound button turns it on, never by a tap or a
 * click on the game. The engine's SDL resumes its AudioContext on the visitor's first gesture
 * anywhere, so a suspended context is not enough: every context the engine makes plays through a
 * gain of its own, which only the page's message sets. Wrapped before the engine's script runs.
 */
var soundOn = false;
var soundGains = []; /* read by the page check, which sees what visitors hear */
var RealAudioContext = window.AudioContext || window.webkitAudioContext;
if (RealAudioContext) {
    var GatedAudioContext = function (options) {
        var ctx = new RealAudioContext(options);
        var gain = ctx.createGain();
        gain.gain.value = soundOn ? 1 : 0;
        gain.connect(ctx.destination);
        /* the engine connects to `destination`: give it the gate, not the speakers */
        Object.defineProperty(ctx, 'destination', { value: gain });
        soundGains.push(gain);
        return ctx;
    };
    window.AudioContext = GatedAudioContext;
    window.webkitAudioContext = GatedAudioContext;
}
function setSound(on) {
    soundOn = on;
    soundGains.forEach(function (gain) {
        gain.gain.value = on ? 1 : 0;
    });
}
var say = function (text) {
    statusLine.textContent = text;
};
/* the engine stopped, or never got its game: said here, and the page is told (only that), so its
 * loading bar does not wait for a game that will not run (DEMO-32) */
var stopped = function (text) {
    say(text);
    window.parent.postMessage({ type: 'gameslate-demo:stopped' }, window.location.origin);
};

/* the frame's own policy forbids an inline handler, so the right-click menu is stopped here */
document.getElementById('canvas').addEventListener('contextmenu', function (e) {
    e.preventDefault();
});

var Module = {
    noInitialRun: true,
    canvas: document.getElementById('canvas'),
    print: function (text) {
        console.log(text);
    },
    printErr: function (text) {
        console.warn(text);
    },
    preRun: [
        function () {
            Module.addRunDependency('iwad');
            fetch('../game/freedoom1.wad')
                .then(function (r) {
                    if (!r.ok) throw new Error('freedoom1.wad: HTTP ' + r.status);
                    return r.arrayBuffer();
                })
                .then(function (bytes) {
                    Module.FS.writeFile('freedoom1.wad', new Uint8Array(bytes));
                    Module.removeRunDependency('iwad');
                })
                .catch(function (e) {
                    stopped('The game could not load: ' + e.message);
                });
        },
    ],
    onRuntimeInitialized: function () {
        say('');
        /* emscripten defines callMain in the page it makes */
        /* global callMain */
        /* onto the title screen, not into a level (DEMO-30): left alone, the game plays its own
         * title and demo reels; a new game starts only on the page's Start button (below) or a
         * visitor's own keys */
        /* -nograbmouse: the engine never locks the pointer, so a click outside the game always
         * reaches the page and gives the keyboard back (DEMO-31) */
        callMain(['-iwad', 'freedoom1.wad', '-window', '-nogui', '-nomusic', '-nograbmouse']);
        var last = 0;
        var lastAt = Date.now();
        setInterval(function () {
            var now = Module._gs_tics();
            var at = Date.now();
            /* per second of wall clock: a hidden tab slows its timers, and an interval can be
             * many seconds long */
            var seconds = (at - lastAt) / 1000;
            var rate = seconds > 0 ? Math.round((now - last) / seconds) : 0;
            window.parent.postMessage(
                { type: 'gameslate-demo:tics', tics: Math.min(1000, Math.max(0, rate)) },
                window.location.origin,
            );
            last = now;
            lastAt = at;
        }, 1000);
    },
};
window.onerror = function (message) {
    stopped('The engine stopped: ' + message);
};

/*
 * The keyboard (DEMO-31). Keys reach this page only while it has the focus: a click on the game
 * takes it, a click outside (or anything else that moves the focus) gives it back. The engine
 * already reads the arrows, Ctrl (fire), Space (use), Shift (run), 1-7 (weapons), Enter and Esc
 * (the menu); W A S D and E are translated here to the keys it is bound to, so the engine itself
 * is not patched. Keys this script sends itself are marked and not translated again.
 */
/* global KeyboardEvent */
var KEYS = {
    ArrowUp: { key: 'ArrowUp', keyCode: 38 },
    ArrowDown: { key: 'ArrowDown', keyCode: 40 },
    Comma: { key: ',', keyCode: 188 },
    Period: { key: '.', keyCode: 190 },
    Space: { key: ' ', keyCode: 32 },
    Enter: { key: 'Enter', keyCode: 13 },
};
var REMAP = { KeyW: 'ArrowUp', KeyS: 'ArrowDown', KeyA: 'Comma', KeyD: 'Period', KeyE: 'Space' };
var GAME_KEYS =
    /^(Arrow(Up|Down|Left|Right)|Space|Enter|Escape|Control(Left|Right)|Shift(Left|Right)|Digit[1-7])$/;
var held = {}; /* source key code -> the engine key it stands for */
var holds = {}; /* engine key -> how many keys the visitor holds on it */

function send(type, code) {
    var k = KEYS[code];
    var event = new KeyboardEvent(type, {
        key: k.key,
        code: code,
        bubbles: true,
        cancelable: true,
    });
    /* the legacy field the engine's SDL still reads is not settable by the constructor */
    Object.defineProperty(event, 'keyCode', { value: k.keyCode });
    Object.defineProperty(event, 'which', { value: k.keyCode });
    /* marked, so this script does not translate its own keys again */
    event.gameslateSent = true;
    document.dispatchEvent(event);
}

function onKey(type) {
    return function (e) {
        if (e.gameslateSent) return;
        var to = REMAP[e.code];
        if (to) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (type === 'keydown') {
                if (held[e.code]) return;
                held[e.code] = to;
                holds[to] = (holds[to] || 0) + 1;
                if (holds[to] === 1) send('keydown', to);
            } else if (held[e.code]) {
                release(e.code);
            }
            return;
        }
        /* a real arrow held with W: W's release must not let go of it */
        if (KEYS[e.code])
            holds[e.code] = Math.max(
                0,
                (holds[e.code] || 0) + (type === 'keydown' ? (e.repeat ? 0 : 1) : -1),
            );
        /* Tab leaves the game (a keyboard user is never trapped): the engine does not get it */
        if (e.code === 'Tab') {
            e.stopImmediatePropagation();
            return;
        }
        /* the keys the engine reads itself: keep them from scrolling or moving the page */
        if (GAME_KEYS.test(e.code)) e.preventDefault();
    };
}
window.addEventListener('keydown', onKey('keydown'), true);
window.addEventListener('keyup', onKey('keyup'), true);

/* the page says whether the keyboard is on the game, and nothing sticks when it is given back */
function focusMessage(focused) {
    window.parent.postMessage(
        { type: 'gameslate-demo:focus', focused: focused },
        window.location.origin,
    );
}
function release(code) {
    var to = held[code];
    delete held[code];
    holds[to] = Math.max(0, (holds[to] || 0) - 1);
    if (holds[to] === 0) send('keyup', to);
}
function releaseHeld() {
    Object.keys(held).forEach(release);
    holds = {};
}
window.addEventListener('focus', function () {
    focusMessage(true);
});
window.addEventListener('blur', function () {
    releaseHeld();
    /* told as false, not asked: document.hasFocus() can still say true inside the blur event */
    focusMessage(false);
});
/* and asked now and then as well: a focus that leaves without an event (the page behind a
 * dialog, a window switch) must not leave the page saying the keyboard is on the game */
var lastFocused = false;
setInterval(function () {
    var now = document.hasFocus();
    if (now !== lastFocused) {
        lastFocused = now;
        if (!now) releaseHeld();
        focusMessage(now);
    }
}, 300);
document.getElementById('canvas').addEventListener('mousedown', function () {
    document.getElementById('canvas').focus();
});

/* Start (DEMO-30): the page asks, and the menu is walked: New Game, the first episode, the
 * default skill. Sound (DEMO-33): the page's button turns it on or off. Only the page that holds
 * this frame is heard. */
window.addEventListener('message', function (e) {
    if (e.source !== window.parent || e.origin !== window.location.origin) return;
    if (e.data && e.data.type === 'gameslate-demo:sound' && typeof e.data.on === 'boolean') {
        setSound(e.data.on);
        return;
    }
    if (!e.data || e.data.type !== 'gameslate-demo:start') return;
    var presses = 0;
    var timer = setInterval(function () {
        send('keydown', 'Enter');
        setTimeout(function () {
            send('keyup', 'Enter');
        }, 60);
        presses += 1;
        if (presses >= 4) clearInterval(timer);
    }, 350);
});
