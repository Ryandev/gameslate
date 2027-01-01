/*
 * The silence watchdog of a remote check (REMOTE-29, REMOTE-30): a check that prints nothing for
 * SILENCE_LIMIT_MS of running time is stopped, rather than left to the two-hour budget.
 * Pure decisions here; `remote-check-group.mjs` ticks them and `remote-check-runner.mjs` keeps
 * the record of repeats.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/*
 * Running time without a line of output. The longest single test file of a healthy local run of
 * the core was 36 s (2026-12-26: 154 files in 48 s), so this is about 8 times that. On the PC healthy
 * checks take 28 to 134 s in all, a healthy core run reads 767 of 767 test files and the hung run
 * 766 of 767: five minutes has plenty of room.
 */
export const SILENCE_LIMIT_MS = 5 * 60_000;
/* the files a stop names, so a run that never got going doesn't print the whole suite */
export const MAX_NAMED_FILES = 20;
/* The most test files vitest runs at once on a machine the check runs on (a worker per core, less
 * one): what is left of a run is what could have hung only when it is no more than this, and
 * nothing is left over unnamed. A stop earlier names files still queued, which never ran. */
export const MAX_RUNNING_FILES = 16;

/** Milliseconds of running time since the last output: time spent paused doesn't count. */
export function silentFor({ now, lastOutputAt, pausedMs, pausedMsAtOutput }) {
    return now - lastOutputAt - (pausedMs - pausedMsAtOutput);
}

/** `{ kind: 'stop' | 'continue' }`: a paused check is never stopped for silence. */
export function decideSilence({ silentForMs, paused, limitMs }) {
    if (paused) return { kind: 'continue' };
    return silentForMs > limitMs ? { kind: 'stop' } : { kind: 'continue' };
}

/* vitest's default reporter prints " ✓ |node| path/x.test.ts (12 tests) 34ms" when a file ends */
const FILE_LINE = /^\s*\S\s+(?:\|[\w-]+\|\s+)?(\S+\.test\.tsx?)\s+\(\d+ tests?/;

/** The test file a reporter line says has ended, or undefined. */
export function reportedFile(line) {
    return FILE_LINE.exec(line)?.[1];
}

/** The files of `all` not in `reported`: at most MAX_NAMED_FILES, sorted, and how many more. */
export function unreportedFiles(all, reported) {
    const left = all.filter(file => !reported.has(file)).sort();
    return {
        named: left.slice(0, MAX_NAMED_FILES),
        more: Math.max(0, left.length - MAX_NAMED_FILES),
    };
}

const HANGS_VERSION = 1;

/** The files stopped for silence on this repo before, name to times; empty when none. */
export function readHangs(file) {
    if (!fs.existsSync(file)) return {};
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (record?.version !== HANGS_VERSION) throw new Error(`${file}: not a hang record`);
    return record.files;
}

/** Adds `files` to the record; returns those that were in it already (REMOTE-30). */
export function recordHangs(file, files) {
    const before = readHangs(file);
    const repeats = files.filter(name => before[name] !== undefined);
    const after = { ...before };
    for (const name of files) after[name] = (after[name] ?? 0) + 1;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    /* whole or not at all: up to three checks run at once, and a write in place can be read half done */
    const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ version: HANGS_VERSION, files: after }), {
        mode: 0o600,
    });
    fs.renameSync(temporary, file);
    return repeats;
}

/** The lines the runner says when it stops a silent check. */
export function silenceMessage({ limitMs, named, more, repeats }) {
    const lines = [
        `stopped: no output for ${Math.round(limitMs / 1000)} s of running time (not a test failure: run it again)`,
        named.length === 0
            ? 'every test file had been reported'
            : `test files not reported: ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}`,
    ];
    for (const name of repeats)
        lines.push(`${name} hung before: a bug to ticket, not a flake to rerun`);
    return lines;
}

/**
 * What a step's output tells the watchdog: `heard(chunk)` on each chunk, `check()` each poll
 * (`{ kind: 'stop' | 'continue' }`), `reported` the test files whose lines were seen.
 */
export function silenceTracker({ now, watch, limitMs }) {
    let lastOutputAt = now();
    let pausedMsAtOutput = 0;
    let partial = '';
    const reported = new Set();
    return {
        reported,
        heard(chunk) {
            lastOutputAt = now();
            pausedMsAtOutput = watch.pausedMs();
            const lines = (partial + chunk).split('\n');
            partial = lines.pop() ?? '';
            for (const line of lines) {
                const file = reportedFile(line);
                if (file !== undefined) reported.add(file);
            }
        },
        check() {
            const silentForMs = silentFor({
                now: now(),
                lastOutputAt,
                pausedMs: watch.pausedMs(),
                pausedMsAtOutput,
            });
            return decideSilence({ silentForMs, paused: watch.isPaused(), limitMs });
        },
    };
}

/** The test files of the tree at `cwd`, for naming those a silent check never reported. */
export function testFilesOf(cwd) {
    const r = spawnSync('git', ['ls-files', '*.test.ts', '*.test.tsx'], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ls-files in ${cwd} exited ${r.status ?? r.error}`);
    return r.stdout.split('\n').filter(name => name !== '');
}

/** What is said when a silent check is stopped; the files it names are kept for REMOTE-30. */
export function silenceLines({ cwd, hangsFile, reported, limitMs = SILENCE_LIMIT_MS }) {
    const { named, more } = unreportedFiles(testFilesOf(cwd), reported);
    /* REMOTE-30: only what is left of a run that could be what hung is kept and compared */
    const couldHaveHung = more === 0 && named.length <= MAX_RUNNING_FILES;
    const repeats = couldHaveHung ? recordHangs(hangsFile, named) : [];
    return silenceMessage({ limitMs, named, more, repeats });
}

/** The options that hold a step to the silence limit, saying what a stop names (`runGroup`'s). */
export function silenceOptions({ cwd, hangsFile }) {
    return {
        silenceMs: SILENCE_LIMIT_MS,
        onSilence: reported => silenceLines({ cwd, hangsFile, reported }),
    };
}

/** How a run ended when it was stopped: a lapsed lease, the last attempt's silence, or, for one that
 * did not pass, the laptop's connection closed. */
export function endedOf({ attempts = [], status }, leaseLapsed, closed = false) {
    if (leaseLapsed) return 'lease';
    if (attempts[attempts.length - 1]?.ended === 'silence') return 'silence';
    return closed && status !== 0 ? 'closed' : undefined;
}
