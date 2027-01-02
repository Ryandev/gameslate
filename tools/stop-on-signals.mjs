/*
 * What a long-running tool does when it is killed (PACKSHOW-22): SIGINT (Ctrl-C), SIGTERM (`kill`) and SIGHUP
 * (the terminal closing) each run what the tool registered to stop, last registered first, and then end the
 * process with the shell's usual code for that signal. Without it a killed tool leaves its daemon up on a port
 * and its temporary folder on disk. `target` and `exit` are injected in the test.
 *
 * A stop registered once the tool is stopping runs at once, and the exit waits for it (DEMO-89): a daemon that was
 * being started when the signal came is stopped too. A second signal, while a stop is still under way, forces:
 * each stop not yet done has its `force` run (the kill by its recorded handle, SIGKILL) and the process ends at
 * once with the first signal's code, so a daemon that will not stop never holds the tool for good (DEMO-89).
 */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
export const EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
/* launched with none of Playwright's own signal handlers: it would end the process before ours has stopped what
 * the tool started (DEMO-91) */
export const OWN_SIGNALS = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };

/* each function that is one, and a line for one that throws, so the next still runs */
function callAll(fns, what, say, signal) {
    for (const fn of fns) {
        try {
            fn?.();
        } catch (err) {
            /* Reported: said here, and the next one still runs. */
            say(`${what} after ${signal}: ${err.message}`);
        }
    }
}

/** `{ add(stop, force?) → drop(), first(fn), isStopping, remove() }`: `add` registers an async `stop` (and the sync
 * `force` that kills what it stops for good), and the function it returns un-registers it; `first(fn)` runs `fn` the
 * moment the first signal is heard, before any stop; `remove` takes the handlers off `target`, for a tool that ended
 * by itself. */
export function stopOnSignals({
    target = process,
    exit = code => process.exit(code),
    say = text => console.error(text),
} = {}) {
    const stops = [];
    const firsts = [];
    /* the stops not yet done, under way or still to run, and those that came after the signal */
    const waiting = new Set();
    const late = new Set();
    let heard;
    let isEnded = false;
    const end = () => {
        if (isEnded) return;
        isEnded = true;
        exit(EXIT_CODES[heard]);
    };
    const run = async entry => {
        try {
            await entry.stop();
        } catch (err) {
            /* Reported: said here, and the next stop still runs. */
            say(`a stop failed after ${heard}: ${err.message}`);
        } finally {
            waiting.delete(entry);
        }
    };
    const runLate = entry => {
        waiting.add(entry);
        const done = run(entry).finally(() => late.delete(done));
        late.add(done);
    };
    const stopAll = async () => {
        const order = stops.splice(0).reverse();
        for (const entry of order) waiting.add(entry);
        for (const entry of order) await run(entry);
        while (late.size > 0) await Promise.all([...late]);
        end();
    };
    const forceAll = () => {
        const kills = [...waiting, ...stops.splice(0)].map(entry => entry.force);
        callAll(kills, 'a kill failed', say, heard);
        end();
    };
    const runFirsts = () => callAll(firsts, 'a first step failed', say, heard);
    const handlers = STOP_SIGNALS.map(signal => [
        signal,
        () => {
            if (heard !== undefined) return forceAll();
            heard = signal;
            runFirsts();
            void stopAll();
        },
    ]);
    for (const [signal, handler] of handlers) target.on(signal, handler);
    return {
        get isStopping() {
            return heard !== undefined;
        },
        first(fn) {
            firsts.push(fn);
            if (heard !== undefined) fn();
        },
        add(stop, force) {
            const entry = { stop, force };
            if (heard !== undefined) {
                runLate(entry);
                return () => {};
            }
            stops.push(entry);
            return () => {
                const at = stops.indexOf(entry);
                if (at >= 0) stops.splice(at, 1);
            };
        },
        remove() {
            for (const [signal, handler] of handlers) target.off(signal, handler);
        },
    };
}
