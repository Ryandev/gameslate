/*
 * The engine's page: loads the game's WAD from the site (../game/), starts the engine and tells
 * the page around it how many game tics ran in the last second (DEMO-12). Nothing else leaves it.
 */
var statusLine = document.getElementById('status');
var say = function (text) {
    statusLine.textContent = text;
};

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
        callMain(['-iwad', 'freedoom1.wad', '-window', '-nogui', '-nomusic']);
        var last = 0;
        setInterval(function () {
            var now = Module._gs_tics();
            window.parent.postMessage(
                { type: 'gameslate-demo:tics', tics: Math.max(0, now - last) },
                window.location.origin,
            );
            last = now;
        }, 1000);
    },
};
window.onerror = function (message) {
    say('The engine stopped: ' + message);
};
