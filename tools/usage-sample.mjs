import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/*
 * Measures one running process on Linux (the gaming PC) so principle 9's numbers are taken the
 * same way each time and say how they were taken. CPU is the change in the process's own CPU
 * time between samples: `ps`'s %cpu is an average over the whole life of the process, which
 * would hide a map build inside hours of idling.
 */

const TICKS_PER_SECOND = 100; /* Linux's USER_HZ, the unit /proc/<pid>/stat counts CPU time in. */
const KB_PER_MB = 1024;

/** utime + stime, in ticks, from /proc/<pid>/stat. The name field may hold spaces and brackets. */
export function parseProcStat(text) {
    const afterName = text.slice(text.lastIndexOf(')') + 2).split(' ');
    /* Fields after the name start at `state` (field 3); utime and stime are fields 14 and 15. */
    const utime = Number(afterName[11]);
    const stime = Number(afterName[12]);
    if (!Number.isInteger(utime) || !Number.isInteger(stime))
        throw new Error('/proc stat has no utime and stime');
    return utime + stime;
}

/** VmRSS, in kB, from /proc/<pid>/status. */
export function parseProcStatusRssKb(text) {
    const match = /^VmRSS:\s+(\d+) kB$/m.exec(text);
    if (!match) throw new Error('/proc status has no VmRSS');
    return Number(match[1]);
}

/** Mean and peak CPU (cores) and memory (MB) over at least two samples. */
export function summariseUsage(samples, ticksPerSecond) {
    if (samples.length < 2) throw new Error(`need at least 2 samples, got ${samples.length}`);
    const cpu = [];
    for (let i = 1; i < samples.length; i++) {
        const seconds = (samples[i].atMs - samples[i - 1].atMs) / 1000;
        if (seconds <= 0) throw new Error('samples are not in time order');
        cpu.push((samples[i].cpuTicks - samples[i - 1].cpuTicks) / ticksPerSecond / seconds);
    }
    const rssMb = samples.map(s => s.rssKb / KB_PER_MB);
    const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
    const spanSeconds = (samples[samples.length - 1].atMs - samples[0].atMs) / 1000;
    return {
        samples: samples.length,
        intervalSeconds: spanSeconds / (samples.length - 1),
        meanCpuCores: mean(cpu),
        peakCpuCores: Math.max(...cpu),
        meanRssMb: mean(rssMb),
        peakRssMb: Math.max(...rssMb),
    };
}

/** The line to paste next to a measurement: the numbers and how they were taken. */
export function formatUsage(summary, pid, date) {
    return (
        `${date}: mean ${(summary.meanCpuCores * 100).toFixed(1)}% of one core ` +
        `(peak ${(summary.peakCpuCores * 100).toFixed(1)}%), ` +
        `mean ${summary.meanRssMb.toFixed(0)} MB resident (peak ${summary.peakRssMb.toFixed(0)} MB); ` +
        `pid ${pid}, ${summary.samples} samples ${summary.intervalSeconds.toFixed(1)} s apart, ` +
        `CPU from /proc/<pid>/stat deltas, memory VmRSS`
    );
}

const MAX_SECONDS = 3600;
const EXIT_FAILED = 1;
const EXIT_ENDED_EARLY = 2;

const realDeps = {
    readFile: path => readFileSync(path, 'utf8'),
    sleep,
    now: () => performance.now(),
    hasProc: () => existsSync('/proc/self/stat'),
    today: () => new Date().toLocaleDateString('en-CA') /* local date, YYYY-MM-DD */,
    out: line => console.log(line),
    err: line => console.error(line),
};

/** A read of the process's /proc files that failed, with the system's reason. */
class ReadError extends Error {}

function readProcFile(path, deps) {
    try {
        return deps.readFile(path);
    } catch (cause) {
        const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null;
        throw new ReadError(String(code ?? (cause instanceof Error ? cause.message : cause)), {
            cause,
        });
    }
}

/* A file that read but is not in the expected form is a plain Error naming the file: not "ended". */
function parseProcFile(path, text, parse) {
    try {
        return parse(text);
    } catch (cause) {
        throw new Error(`${path}: ${cause instanceof Error ? cause.message : cause}`, { cause });
    }
}

function takeSample(pid, deps) {
    const atMs = deps.now();
    const statPath = `/proc/${pid}/stat`;
    const statusPath = `/proc/${pid}/status`;
    return {
        atMs,
        cpuTicks: parseProcFile(statPath, readProcFile(statPath, deps), parseProcStat),
        rssKb: parseProcFile(statusPath, readProcFile(statusPath, deps), parseProcStatusRssKb),
    };
}

/**
 * Samples the process and prints the summary line. Returns the exit code: 0 for a full run, 1 for
 * a failure with nothing to report, 2 when the process ended after at least two samples (the
 * summary of those is printed first, and it says it ended early).
 */
export async function main(argv, deps = realDeps) {
    const samples = [];
    let pid = NaN;
    try {
        const { values } = parseArgs({
            args: argv,
            options: { pid: { type: 'string' }, seconds: { type: 'string', default: '60' } },
        });
        pid = Number(values.pid);
        const seconds = Number(values.seconds);
        if (!Number.isInteger(pid) || pid <= 0) throw new Error('--pid <process id> is required');
        if (!Number.isInteger(seconds) || seconds < 2 || seconds > MAX_SECONDS)
            throw new Error(`--seconds must be a whole number from 2 to ${MAX_SECONDS}`);
        for (let i = 0; i <= seconds; i++) {
            samples.push(takeSample(pid, deps));
            if (i < seconds) await deps.sleep(1000);
        }
        deps.out(formatUsage(summariseUsage(samples, TICKS_PER_SECOND), pid, deps.today()));
        return 0;
    } catch (error) {
        /*
         * Fail loud, in one line and a non-zero exit, instead of a stack trace. It recovers what
         * it can: samples already taken are summarised and printed (exit 2, so a script knows the
         * run was cut short); with fewer than two there is nothing to report, so exit 1.
         */
        const reason = error instanceof Error ? error.message : String(error);
        if (!(error instanceof ReadError)) {
            deps.err(`usage-sample: ${reason}`);
            return EXIT_FAILED;
        }
        if (!deps.hasProc()) {
            deps.err('usage-sample: needs Linux /proc (there is no /proc here)');
            return EXIT_FAILED;
        }
        deps.err(
            `usage-sample: process ${pid} cannot be read (it ended, or this is not Linux): ${reason}`,
        );
        if (samples.length < 2) return EXIT_FAILED;
        deps.out(formatUsage(summariseUsage(samples, TICKS_PER_SECOND), pid, deps.today()));
        deps.err(`usage-sample: the process ended early, after ${samples.length} samples`);
        return EXIT_ENDED_EARLY;
    }
}

/* Compared as real paths: a plain `file://${argv[1]}` is false with spaces, non-ASCII or symlinks. */
function isEntryPoint() {
    const entry = process.argv[1];
    if (!entry) return false;
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
}

if (isEntryPoint()) process.exitCode = await main(process.argv.slice(2));
