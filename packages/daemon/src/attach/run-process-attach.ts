import { daemonLoop, LOOP_TASK } from '../loop-watch.js';
import { runTicks } from './tick-pace.js';

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs `attach` every `intervalMs`; returns the stop. */
export function runProcessAttach(
    attach: { tick(): void | Promise<void>; close(): void },
    intervalMs: number,
    log: (line: string) => void = line => console.error(line),
    what: { said: string; label: string } = {
        said: "the emulator's memory",
        label: LOOP_TASK.emulatorRead,
    },
): () => void {
    /* the same failure recurs at every look: said once, and again only when it changes */
    let last: string | null = null;
    const failed = (e: unknown) => {
        /* Reported: any failure of the whole tick (a memory read, or a bug in it) is logged once
         * per distinct message; the next tick tries again */
        const line = `Reading ${what.said}: ${messageOf(e)}`;
        if (line !== last) log(line);
        last = line;
    };
    const stopTicks = runTicks(() => {
        try {
            /* a tick may await the plugin's open: its failure is reported when it ends */
            return Promise.resolve(daemonLoop.run(what.label, () => attach.tick())).then(() => {
                last = null;
            }, failed);
        } catch (e) {
            /* Reported: a tick that throws before it first awaits, said by `failed` as any other */
            failed(e);
            return undefined;
        }
    }, intervalMs);
    return () => {
        stopTicks();
        attach.close();
    };
}
