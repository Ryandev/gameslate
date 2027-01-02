/*
 * What a long-running tool does when it is killed (PACKSHOW-22): SIGINT (Ctrl-C), SIGTERM (`kill`) and SIGHUP
 * (the terminal closing) each run what the tool registered to stop, last registered first, and then end the
 * process with the shell's usual code for that signal. Without it a killed tool leaves its daemon up on a port
 * and its temporary folder on disk. `target` and `exit` are injected in the test.
 */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
export const EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

/** `{ add(stop) → drop(), remove() }`: `add` registers an async `stop`, and the function it returns
 * un-registers it; `remove` takes the handlers off `target`, for a tool that ended by itself. */
export function stopOnSignals({
    target = process,
    exit = code => process.exit(code),
    say = text => console.error(text),
} = {}) {
    const stops = [];
    let isStopping = false;
    const stopAll = async signal => {
        for (const stop of stops.splice(0).reverse()) {
            try {
                await stop();
            } catch (err) {
                /* Reported: said here, and the next stop still runs. */
                say(`a stop failed after ${signal}: ${err.message}`);
            }
        }
        exit(EXIT_CODES[signal]);
    };
    const handlers = STOP_SIGNALS.map(signal => [
        signal,
        () => {
            /* a second signal while the first is being answered is ignored: the answer is under way */
            if (isStopping) return;
            isStopping = true;
            void stopAll(signal);
        },
    ]);
    for (const [signal, handler] of handlers) target.on(signal, handler);
    return {
        add(stop) {
            stops.push(stop);
            return () => {
                const at = stops.indexOf(stop);
                if (at >= 0) stops.splice(at, 1);
            };
        },
        remove() {
            for (const [signal, handler] of handlers) target.off(signal, handler);
        },
    };
}
