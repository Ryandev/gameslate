/*
 * `yarn ui:demo` in parts that run beside each other (docs/specs/demo-page.md, DEMO-69 to DEMO-72):
 * each part has a demo daemon, a port and a Chromium of its own, and they share one build, one
 * WebKit (a remote demo's laptop takes one client, REMOTE-12) and one verdict.
 */
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers';

export const PARTS_ENV = 'MABEL_DEMO_PARTS';
/* past four the longest game alone decides the time (docs/remote-check.md, "In parts") */
export const MOST_AT_ONCE = 4;
/* what a part may use at its peak, with room: a machine short of either runs fewer at once */
export const THREADS_PER_PART = 4;
export const BYTES_PER_PART = 2.5 * 1024 ** 3;

/** How many parts run at once: `MABEL_DEMO_PARTS`, or what the machine has room for, 1 to 4. */
export function partsAtOnce(
    env = process.env,
    { threads = os.availableParallelism(), freeBytes = os.freemem() } = {},
) {
    const asked = env[PARTS_ENV];
    if (asked !== undefined) {
        if (!/^[1-9]\d?$/.test(asked))
            throw new Error(`${PARTS_ENV} is ${JSON.stringify(asked)}, not a number from 1 to 99`);
        return Number(asked);
    }
    const room = Math.min(threads / THREADS_PER_PART, freeBytes / BYTES_PER_PART, MOST_AT_ONCE);
    return Math.max(1, Math.floor(room));
}

/**
 * Runs `work(item)` for every item, `atOnce` at a time, started in the list's order. Resolves to
 * the results in that order once every one has ended; `work` answers for its own failures.
 */
export async function inTurns(items, atOnce, work) {
    const results = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await work(items[i]);
        }
    };
    await Promise.all(Array.from({ length: atOnce }, worker));
    return results;
}

/** A gate for what the parts share: work given to it runs one at a time, in the order given. */
export function oneAtATime() {
    let last = Promise.resolve();
    return work => {
        const turn = last.then(work);
        /* Recovered: a failure is the caller's, who holds `turn`; the next still gets its turn */
        last = turn.catch(() => undefined);
        return turn;
    };
}

/* the parts share one WebKit, whose pages share one clipboard: every check that copies takes its
 * turn here, from its copy to its paste (DEMO-72) */
export const withClipboard = oneAtATime();

/**
 * Every part, then the shared browser closed. A promise a check left behind (a wait whose page has
 * closed) is one of `failures` too: the closing browser rejects those last, and `verdict` waits to
 * hear them. One that comes later still sets the exit code. `heard(line)` is told of each too. The
 * failures `close` resolves to are the run's as well.
 */
export async function demoRun({ parts, atOnce, failures, close, heard = () => undefined }) {
    process.on('unhandledRejection', err => {
        const line = `[a check's own promise] ${err instanceof Error ? err.stack : String(err)}`;
        failures.push(line);
        heard(line);
        process.exitCode = 1;
        console.error(line);
    });
    try {
        failures.push(...(await runParts(parts, atOnce)));
    } finally {
        failures.push(...((await close()) ?? []));
    }
}

/** How many parts the verdict stands on: every one, those kept from a run cut off included. */
export const partsLine = (parts, kept) =>
    `${parts.length} parts${kept.length === 0 ? '' : ` (${kept.length} kept)`}`;

/** The run's `end`, once a promise already rejected has been heard. */
export async function verdict(end) {
    await new Promise(resolve => setImmediate(resolve));
    end();
}

/**
 * Runs the demo's parts (`{ name, run }`), `atOnce` at a time, and says how long each took. One
 * that throws fails under its name and the others still run; resolves to those failure lines.
 */
export async function runParts(parts, atOnce, log = console.log) {
    const failures = await inTurns(parts, atOnce, async ({ name, run }) => {
        const start = performance.now();
        const took = () => `${Math.round((performance.now() - start) / 1000)} s`;
        try {
            await run();
            log(`ui:demo: part ${name} ended after ${took()}`);
            return [];
        } catch (err) {
            /* Reported: the part's failure, which fails the run once the others have ended */
            log(`ui:demo: part ${name} stopped after ${took()}`);
            return [`[${name}] ${err instanceof Error ? err.message : String(err)}`];
        }
    });
    return failures.flat();
}
