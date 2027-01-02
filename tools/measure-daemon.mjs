#!/usr/bin/env node
/**
 * Measures the daemon's memory and CPU (#339): figures only, no limits, no fixes.
 *
 *   node tools/measure-daemon.mjs [--minutes 10] [--interval 60] [--plugins a,b|none|all]
 *                                 [--packs] [--after-minutes 3] [--json <new file>]
 *
 * Starts `dist/mabel-demo.mjs daemon` (the demo's entry, built by `yarn build`; on the gaming PC
 * use `--bundle dist/mabel.mjs` for the shipped one) as a child it owns, with a throwaway HOME,
 * a port the system gives, no game attach, and the plugins' folder as named (`--plugins`: ids
 * from dist/plugins, linked into a temp folder; default all). It samples at the start and every
 * `--interval` seconds for `--minutes`, then (with `--packs`) asks GET /api/packs/<game> for every
 * game of the loaded plugins and samples for `--after-minutes` more. Each sample is the daemon's
 * own process.memoryUsage() (through tools/measure-daemon-probe.mjs, over IPC) beside `ps`.
 * Stops only the child it started, by its pid, and removes only the temp folder it made.
 * Reads no game files and touches none of the player's folders.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
    growth,
    heapSpaceTable,
    measuredEnv,
    nodeArgsLine,
    parsePsLine,
    parseSmapsRollup,
    summaryTable,
} from './measure-daemon-lib.mjs';
import { stopOnSignals } from './stop-on-signals.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'tools/measure-daemon-probe.mjs');
const UP_LIMIT_MS = 120_000;
const SETTLE_MS = 5_000;

function options(argv) {
    const given = new Map();
    const flags = new Set();
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--packs') flags.add('packs');
        else if (arg === '--each-plugin') flags.add('each');
        else if (arg.startsWith('--')) {
            const value = argv[++i];
            if (value === undefined) throw new Error(`${arg} needs a value`);
            given.set(arg.slice(2), value);
        } else throw new Error(`unknown argument ${arg}`);
    }
    return {
        minutes: Number(given.get('minutes') ?? 10),
        intervalS: Number(given.get('interval') ?? 60),
        afterMinutes: Number(given.get('after-minutes') ?? 3),
        plugins: given.get('plugins') ?? 'all',
        bundle: path.resolve(ROOT, given.get('bundle') ?? 'dist/mabel-demo.mjs'),
        json: given.get('json'),
        /* flags for the measured Node, to compare a setting with the same tool */
        nodeArgs: (given.get('node-args') ?? '').split(' ').filter(a => a !== ''),
        packs: flags.has('packs'),
        each: flags.has('each'),
    };
}

async function freePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port from the system');
    await new Promise(resolve => server.close(resolve));
    return address.port;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* the plugins' folder: every built plugin, or the named ones, or none, linked into `home` */
function pluginsFolder(home, which) {
    const built = path.join(ROOT, 'dist/plugins');
    const all = fs.existsSync(built) ? fs.readdirSync(built) : [];
    const ids = which === 'all' ? all : which === 'none' ? [] : which.split(',');
    const dir = path.join(home, 'plugins');
    fs.mkdirSync(dir);
    for (const id of ids) {
        if (!all.includes(id)) throw new Error(`no built plugin ${id} in dist/plugins`);
        fs.cpSync(path.join(built, id), path.join(dir, id), { recursive: true });
    }
    const games = ids.flatMap(id => {
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, id, 'manifest.json'), 'utf8'));
        return manifest.games.map(game => game.id);
    });
    return { dir, ids, games };
}

function psOf(pid) {
    const r = spawnSync('ps', ['-o', 'rss=,vsz=,time=', '-p', String(pid)], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ps -p ${pid} failed: ${r.stderr}`);
    return parsePsLine(r.stdout);
}

/* The process's own memory (Private_Clean + Private_Dirty), read from outside by the parent. Only
 * Linux has it; elsewhere null, and the table says it is not measured (never a made-up number). */
function ownMemoryOf(pid) {
    if (os.platform() !== 'linux') return null;
    return parseSmapsRollup(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
}

function askProbe(child) {
    return new Promise((resolve, reject) => {
        const limit = setTimeout(
            () => reject(new Error('the daemon did not answer a sample')),
            30_000,
        );
        const onMessage = message => {
            if (message?.kind !== 'sample') return;
            clearTimeout(limit);
            child.off('message', onMessage);
            resolve(message);
        };
        child.on('message', onMessage);
        child.send('sample');
    });
}

async function waitUp(port, child) {
    const end = Date.now() + UP_LIMIT_MS;
    while (Date.now() < end) {
        if (child.exitCode !== null) throw new Error(`the daemon ended with ${child.exitCode}`);
        try {
            const r = await fetch(`http://127.0.0.1:${port}/healthz`);
            if (r.ok) return;
        } catch {
            /* Recovered: not listening yet; asked again until the limit */
        }
        await sleep(250);
    }
    throw new Error(`the daemon was not up in ${UP_LIMIT_MS / 1000} s`);
}

/* `--each-plugin`: a run of its own (start-up sample, then the packs) for each built plugin alone,
 * one after the other, printing only the plugin line and the two rows: what each costs */
async function eachPlugin(bundle, nodeArgs, signals) {
    const built = path.join(ROOT, 'dist/plugins');
    for (const id of fs.readdirSync(built).sort()) {
        /* a run not yet started when the signal came is never started (DEMO-93) */
        if (signals.isStopping) return;
        const run = spawn(
            process.execPath,
            [
                fileURLToPath(import.meta.url),
                '--minutes',
                '0.34',
                '--interval',
                '20',
                '--packs',
                '--after-minutes',
                '0',
                '--plugins',
                id,
                '--bundle',
                bundle,
                '--node-args',
                nodeArgs.join(' '),
            ],
            { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        const r = await finished(run, signals);
        if (r.status !== 0) throw new Error(`the run for ${id} failed: ${r.stderr}`);
        for (const line of r.stdout.split('\n'))
            if (/^plugins|^\| (start|idle|after)/.test(line)) console.log(line);
    }
}

/* what a run prints, and writes with --json (a new file: never over another) */
function report({ opts, ids, games, samples, errors }) {
    console.log(`plugins: ${ids.length} (${ids.join(', ') || 'none'}); games: ${games.length}`);
    console.log(
        `node ${process.version} on ${os.platform()} ${os.arch()}, ${os.cpus().length} cores`,
    );
    console.log(nodeArgsLine(opts.nodeArgs));
    if (os.platform() !== 'linux')
        console.log('own memory is not measured here (Linux only: smaps_rollup)');
    console.log(summaryTable(samples));
    console.log('\nV8 heap by space (MB):');
    console.log(heapSpaceTable(samples));
    const idle = samples.filter(s => s.label.startsWith('idle'));
    if (idle.length > 1)
        console.log(`idle growth, after start-up: ${JSON.stringify(growth(idle))}`);
    if (errors !== '') console.error(`daemon stderr (end):\n${errors}`);
    if (opts.json !== undefined)
        fs.writeFileSync(opts.json, JSON.stringify({ opts, ids, games, samples }, null, 2), {
            flag: 'wx',
        });
}

/* `--each-plugin` with the signals' handlers taken off at its end */
async function eachPluginThenRemove(opts, signals) {
    try {
        await eachPlugin(opts.bundle, opts.nodeArgs, signals);
    } finally {
        signals.remove();
    }
}

/* one run of `--each-plugin` to its end: what it printed and its status, registered with `signals` while it runs (its own
 * handlers stop its daemon on SIGTERM, DEMO-88), so a tool killed in the middle stops it and waits (DEMO-93) */
async function finished(run, signals) {
    let stdout = '';
    let stderr = '';
    run.stdout.on('data', text => (stdout += text));
    run.stderr.on('data', text => (stderr += text));
    const ended = new Promise(resolve => run.once('exit', status => resolve(status)));
    const drop = signals.add(
        () => stopped(run),
        () => void run.kill('SIGKILL'),
    );
    const status = await ended;
    drop();
    return { status, stdout, stderr };
}

/* SIGTERM to the child this tool started, and the wait for it to end; nothing when it already has */
async function stopped(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const ended = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await ended;
}

async function main() {
    const opts = options(process.argv.slice(2));
    /* killed, it stops the daemon it started and removes its folder, and ends with the shell's code (DEMO-88) */
    const signals = stopOnSignals();
    if (opts.each) return eachPluginThenRemove(opts, signals);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-measure-'));
    signals.add(() => fs.rmSync(home, { recursive: true, force: true }));
    const config = path.join(home, '.config/mabel');
    fs.mkdirSync(config, { recursive: true, mode: 0o700 });
    const { dir, ids, games } = pluginsFolder(home, opts.plugins);
    const port = await freePort();
    const child = spawn(
        process.execPath,
        [...opts.nodeArgs, '--import', PROBE, opts.bundle, 'daemon'],
        {
            env: measuredEnv(process.env, home, {
                MABEL_PORT: String(port),
                MABEL_SOCK: path.join(home, 'mabel.sock'),
                MABEL_DIRECT_ATTACH: '0',
                MABEL_PLUGINS_DIR: dir,
                MABEL_WEB_DIR: path.join(ROOT, 'packages/web/dist'),
            }),
            stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        },
    );
    const stopChild = () => stopped(child);
    signals.add(stopChild);
    let errors = '';
    child.stderr.on('data', text => (errors = (errors + text).slice(-4000)));
    const samples = [];
    const startedAt = performance.now();
    const take = async label => {
        const probe = await askProbe(child);
        const ps = psOf(child.pid);
        const own = ownMemoryOf(child.pid);
        samples.push({
            label,
            ownKb: own === null ? null : own.ownKb,
            ownDetail: own,
            spaces: probe.spaces,
            atS: (performance.now() - startedAt) / 1000,
            psRssKb: ps.rssKb,
            psVszKb: ps.vszKb,
            psCpuS: ps.cpuS,
            memory: probe.memory,
            cpu: probe.cpu,
            heap: probe.heap,
        });
    };
    try {
        await waitUp(port, child);
        await sleep(SETTLE_MS);
        await take('start');
        for (let t = opts.intervalS; t <= opts.minutes * 60; t += opts.intervalS) {
            await sleep(opts.intervalS * 1000);
            await take(`idle +${t} s`);
        }
        if (opts.packs) {
            for (const game of games) {
                const r = await fetch(
                    `http://127.0.0.1:${port}/api/packs/${encodeURIComponent(game)}`,
                );
                await r.arrayBuffer();
                if (!r.ok) console.error(`pack ${game}: HTTP ${r.status}`);
            }
            await take(`after ${games.length} packs`);
            for (let t = opts.intervalS; t <= opts.afterMinutes * 60; t += opts.intervalS) {
                await sleep(opts.intervalS * 1000);
                await take(`packs +${t} s`);
            }
        }
    } finally {
        await stopChild();
        fs.rmSync(home, { recursive: true, force: true });
        signals.remove();
    }
    report({ opts, ids, games, samples, errors });
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
