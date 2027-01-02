/*
 * What a remote demo writes down as it goes (REMOTE-36 to 41, docs/remote-check.md), so that a run
 * whose connection to the laptop drops can go on in another: each part as it ends, each failure as it
 * is found, what the checks met, and a sum of the build they ran on. The PC's runner reads the file
 * into the run's record and decides from it (remote-check-resume.mjs); nothing here decides.
 *
 * The one judgement made here is whose fault a failure is, for only the demo can ask: with the link
 * down, a check that uses the laptop's WebKit fails too. So a failure is first written as set aside,
 * and a moment later as a real one, unless the run is being stopped, or the check was using WebKit and
 * WebKit no longer answers. A real one stands for good. A part with either never counts as passed.
 *
 * A promise a check left behind is heard only when its page closes (DEMO-71). So a part that ends with
 * WebKit open has no pass yet: it gets one after the shared WebKit is closed, at the end (`closeWebkit`).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate } from 'node:timers';
import { currentPart, inPart, keepReach, reachOf } from './demo-reach.mjs';

/* the runner's names for them too (remote-check-resume.mjs: its files are copied alone; a test holds
 * the two together) */
export const KEPT_ENV = 'MABEL_DEMO_KEPT';
export const PROGRESS_FILE = '.cache/demo-progress.json';
/* what the demo tests: the web app, the daemon's bundle and the plugins' folders */
export const BUILT_DIRS = ['packages/web/dist', 'dist'];
/* a stop reaches the browsers and this process together: a failure waits this long to hear of it */
export const STOP_HEARD_MS = 250;
export const WEBKIT_ANSWER_MS = 10_000;
const MAX_LINE = 400;
const MAX_LINES = 100;

const sha256 = data => createHash('sha256').update(data).digest('hex');
const wordsOf = err => (err instanceof Error ? err.message : String(err));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/* a promise already rejected has been heard after this, as in `verdict` (demo-parts.mjs) */
const heardAll = () => new Promise(resolve => setImmediate(resolve));

/** One sum over every file of the build in `root`: its path and its bytes. */
export function buildSum(root, dirs = BUILT_DIRS) {
    const lines = dirs.flatMap(dir =>
        fs
            .readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile())
            .map(entry => path.join(entry.parentPath, entry.name))
            .map(file => `${path.relative(root, file)} ${sha256(fs.readFileSync(file))}`),
    );
    return sha256(lines.sort().join('\n'));
}

/**
 * Which parts have WebKit in use, and whether it answers. A context counts from the moment it is asked
 * for until the check closed it with the link still up: one that never opened, or was lost, goes on
 * counting. A lost link closes every context at once, unasked, and only then says it is not connected
 * (Playwright's connectToBrowser), so a context that closed before it was told to was lost.
 */
export function watchWebkit(browser, answerMs = WEBKIT_ANSWER_MS) {
    const open = new Map();
    const count = (part, by) => open.set(part, (open.get(part) ?? 0) + by);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
        const part = currentPart();
        count(part, 1);
        const ctx = await newContext(options);
        const close = ctx.close.bind(ctx);
        let state = 'open';
        ctx.once('close', () => {
            if (state === 'open') state = 'lost';
        });
        ctx.close = async (...args) => {
            const asked = state === 'open';
            if (asked) state = 'closing';
            await close(...args);
            if (asked && browser.isConnected()) count(part, -1);
        };
        return ctx;
    };
    const ask = async () => {
        const ctx = await newContext();
        await ctx.close();
        return browser.isConnected();
    };
    return {
        /* one opened outside every part could be any part's */
        inUse: part =>
            part === undefined || (open.get(part) ?? 0) > 0 || (open.get(undefined) ?? 0) > 0,
        /* Recovered: a WebKit that throws has not answered, which is what is asked */
        answers: () => Promise.race([ask().catch(() => false), sleep(answerMs).then(() => false)]),
    };
}

/** What the runner told this run it may keep: `{ build, passed: [{ name, reach }] }`, or nothing. */
export function readKept(env = process.env) {
    const text = env[KEPT_ENV];
    return text === undefined ? undefined : JSON.parse(text);
}

/* the kept parts by name, none of them when the build is another (`rebuilt`) */
function takeKept(parts, build, kept) {
    const offered = kept?.passed ?? [];
    const unknown = offered.filter(({ name }) => !parts.includes(name));
    if (unknown.length > 0)
        throw new Error(`no part of this demo is named ${unknown.map(p => p.name).join(', ')}`);
    const rebuilt = offered.length > 0 && kept.build !== build;
    const passed = new Map(rebuilt ? [] : offered.map(p => [p.name, { ...p, kept: true }]));
    for (const { name, reach } of passed.values()) keepReach(name, reach);
    return { rebuilt, passed };
}

/**
 * The failures heard, each set aside until judged (this file's head). `changed()` is called when one is
 * found real; `closing(answered)` says whether WebKit answered just before the demo closes it on purpose.
 */
function judgedFailures({ webkit, stopHeard, changed }) {
    let setAside = [];
    const failed = [];
    const waiting = new Set();
    let stopping = false;
    /* undefined until WebKit is closed on purpose */
    let atClose;
    const judge = async (entry, usedWebkit) => {
        await stopHeard();
        /* once closed on purpose it can't answer: what it said just before decides */
        if (stopping || (usedWebkit && !(atClose ?? (await webkit.answers()))) || stopping) return;
        setAside = setAside.filter(e => e !== entry);
        failed.push(entry);
        changed();
    };
    return {
        lists: () => ({
            failed: failed.slice(0, MAX_LINES),
            setAside: setAside.slice(0, MAX_LINES),
        }),
        add: (entry, usedWebkit) => {
            setAside.push(entry);
            const judged = judge(entry, usedWebkit).finally(() => waiting.delete(judged));
            waiting.add(judged);
        },
        stop: () => void (stopping = true),
        closing: answered => void (atClose = answered),
        settled: async () => {
            while (waiting.size > 0) await Promise.all(waiting);
        },
    };
}

/* how many checks each part made, and all of them with those of the parts kept */
function checkCounts(kept) {
    const made = new Map();
    const of = name => made.get(name) ?? 0;
    return {
        of,
        add: () => void made.set(currentPart(), of(currentPart()) + 1),
        total: () =>
            [...made.values(), ...kept.map(p => p.checks)].reduce((all, some) => all + some, 0),
    };
}

/* `closeWebkit`'s work: the held passes given, or the parts that lose theirs as WebKit had gone */
async function closeShared({ close, webkit, failures, unclosed, passed }) {
    await failures.settled();
    const answered = await webkit.answers();
    failures.closing(answered);
    await close();
    await heardAll();
    await failures.settled();
    const held = [...unclosed];
    unclosed.clear();
    if (answered) for (const [name, pass] of held) passed.set(name, pass);
    return answered
        ? []
        : held.map(([name]) => ({
              name,
              line: `[${name}] left a page open on WebKit, which had gone before it was closed`,
          }));
}

/**
 * The run's record. `parts` are every part's names, `build` this build's sum, `kept` what the runner
 * gave (readKept), `webkit` a watchWebkit, `write(text)` puts the file in place, `say(line)` tells the log. Kept parts are taken only
 * on the same build; a kept part this demo doesn't have is refused.
 */
export function demoProgress({
    parts,
    build,
    kept,
    webkit,
    write,
    say = () => undefined,
    stopHeard = () => sleep(STOP_HEARD_MS),
}) {
    const { rebuilt, passed } = takeKept(parts, build, kept);
    const started = new Set();
    const failedIn = new Set();
    /* parts that ended with WebKit open, by name: the pass each gets at the end, if nothing more is heard */
    const unclosed = new Map();
    const checks = checkCounts([...passed.values()]);

    const save = () =>
        write(
            JSON.stringify({
                build,
                rebuilt,
                parts,
                started: [...started],
                passed: [...passed.values()],
                ...failures.lists(),
            }),
        );
    const failures = judgedFailures({ webkit, stopHeard, changed: save });
    const note = (line, part, usedWebkit) => {
        const entry = { ...(part === undefined ? {} : { part }), line: line.slice(0, MAX_LINE) };
        failures.add(entry, usedWebkit);
        /* a failure no part can be named for could be any part's: none has passed for certain */
        for (const passes of [passed, unclosed])
            for (const name of part === undefined ? parts : [part]) passes.delete(name);
        failedIn.add(part);
        save();
    };
    const passOf = name => ({ name, reach: reachOf(name), checks: checks.of(name) });
    /* a part's checks have all run: its pass now, or at the end when it left WebKit open */
    const ended = async name => {
        /* its own browser has closed: what a check left behind there is heard now */
        await heardAll();
        if (failedIn.has(name) || failedIn.has(undefined)) return;
        const open = webkit.inUse(name);
        (open ? unclosed : passed).set(name, passOf(name));
        if (open) say(`ui:demo: part ${name} left a WebKit page open: its pass waits for the end`);
        save();
    };
    save();
    return {
        rebuilt,
        kept: [...passed.keys()],
        /** A check was made, in the part now running. */
        checked: checks.add,
        /** The checks made in this run and in the parts it kept. */
        checksMade: checks.total,
        /** The run is being stopped: whatever fails from now on is the stop's doing. */
        stop: failures.stop,
        /** A check failed, in the part now running. */
        failed: line => note(line, currentPart(), webkit.inUse(currentPart())),
        /** A check that uses no WebKit failed, after the parts. */
        failedAfter: line => {
            const all = [...passed.values()];
            note(line, undefined, false);
            /* it is no part's: the parts keep their passes, and the failure itself decides the run */
            for (const p of all) passed.set(p.name, p);
            save();
        },
        /** Whether every part has a whole pass, so that what no part met was truly never met. */
        everyPartPassed: () => parts.every(name => passed.has(name)),
        /** The part, writing down that it started, and its pass once it ended with no failure. */
        part: ({ name, run }) => ({
            name,
            run: () =>
                inPart(name, async () => {
                    started.add(name);
                    save();
                    await run().catch(err => {
                        note(`[${name}] ${wordsOf(err)}`, name, webkit.inUse(name));
                        throw err;
                    });
                    await ended(name);
                }),
        }),
        /** Once every failure so far has been judged. */
        settled: failures.settled,
        /**
         * Ends every part: closes the shared WebKit with `close()`, hears what the checks left behind on
         * it, and gives the parts that had left it open their pass. Resolves to a failure for each of
         * those when WebKit had gone before: what they left was never heard, so they run again.
         */
        closeWebkit: async close => {
            const lost = await closeShared({ close, webkit, failures, unclosed, passed });
            save();
            for (const { name, line } of lost) note(line, name, true);
            return lost.map(({ line }) => line);
        },
    };
}

/** Puts `text` at `root`'s PROGRESS_FILE whole: a stop midway leaves the one before. */
export function writeProgress(root, text) {
    const file = path.join(root, PROGRESS_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.new`, text);
    fs.renameSync(`${file}.new`, file);
}

/**
 * The demo's progress for its `parts`, by what the environment says: on the PC written down for the
 * runner, elsewhere kept nowhere. Says what this run keeps, or why nothing.
 */
export function progressHere(root, parts, webkit, signals) {
    const kept = readKept();
    const progress = demoProgress({
        parts: parts.map(({ name }) => name),
        build: kept && buildSum(root),
        kept,
        webkit,
        write: text => kept && writeProgress(root, text),
        say: line => kept && console.log(line),
    });
    /* with the run's `signals` the record is closed the moment the signal is heard, before any daemon is stopped (DEMO-92):
     * a part that fails because its daemon went is the stop's doing, not a failure the run may not resume from
     * (REMOTE-36); the code is the same 143. On its own, as before */
    if (kept && signals !== undefined) signals.first(() => progress.stop());
    else if (kept)
        process.on('SIGTERM', () => {
            progress.stop();
            process.exit(143);
        });
    if (progress.rebuilt)
        console.log("ui:demo: this build isn't the first run's: no part is kept, all start over");
    if (progress.kept.length > 0)
        console.log(`ui:demo: passed already: ${progress.kept.join(', ')}`);
    return progress;
}
