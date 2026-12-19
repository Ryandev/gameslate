/*
 * Part of GameSlate's demo page (MIT, docs/specs/demo-page.md). It runs beside the engine, which
 * is GPL-2.0-or-later (see the source offer, licences/SOURCE-OFFER.txt).
 *
 * The engine's page: loads the game's WAD from the site (../game/), starts the engine and tells
 * the page around it how many game tics ran in the last second (DEMO-12). Nothing else leaves it.
 */
var statusLine = document.getElementById('status');
var say = function (text) {
    statusLine.textContent = text;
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
                    say('The game could not load: ' + e.message);
                });
        },
    ],
    onRuntimeInitialized: function () {
        say('');
        /* emscripten defines callMain in the page it makes */
        /* global callMain */
        /* straight into the first level, on Hurt Me Plenty: the app has a map to follow at once */
        callMain([
            '-iwad',
            'freedoom1.wad',
            '-window',
            '-nogui',
            '-nomusic',
            '-warp',
            '1',
            '1',
            '-skill',
            '3',
        ]);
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
    say('The engine stopped: ' + message);
};
