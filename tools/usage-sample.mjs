import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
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

function takeSample(pid) {
    try {
        return {
            atMs: performance.now(),
            cpuTicks: parseProcStat(readFileSync(`/proc/${pid}/stat`, 'utf8')),
            rssKb: parseProcStatusRssKb(readFileSync(`/proc/${pid}/status`, 'utf8')),
        };
    } catch (cause) {
        throw new Error(`process ${pid} cannot be read (gone, or not Linux)`, { cause });
    }
}

async function main() {
    const { values } = parseArgs({
        options: { pid: { type: 'string' }, seconds: { type: 'string', default: '60' } },
    });
    const pid = Number(values.pid);
    const seconds = Number(values.seconds);
    if (!Number.isInteger(pid) || pid <= 0) throw new Error('--pid <process id> is required');
    if (!Number.isInteger(seconds) || seconds < 2) throw new Error('--seconds must be 2 or more');
    const samples = [];
    for (let i = 0; i <= seconds; i++) {
        samples.push(takeSample(pid));
        if (i < seconds) await sleep(1000);
    }
    const date = new Date().toISOString().slice(0, 10);
    console.log(formatUsage(summariseUsage(samples, TICKS_PER_SECOND), pid, date));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
