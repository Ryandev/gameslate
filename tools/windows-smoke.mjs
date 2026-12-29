import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { REMOVE_AFTER_EXIT } from './remove-after-exit.mjs';
import { demoPort } from './demo-daemon.mjs';

/*
 * The tester's zip, unpacked, starts and serves its page (docs/specs/windows.md, WINDOWS-24): its
 * own app\GameSlate.exe runs app\gameslate.mjs as GameSlate.cmd does (the build in app\, which
 * an update replaces whole: docs/specs/updates.md, UPDATES-16), on a port the system says is free, with
 * a home folder of its own (nothing of the machine's account read or written), and GET / answers
 * 200; and Windows reads GameSlate.exe's description as GameSlate (WINDOWS-27). Run by the
 * Windows CI job on the zip `yarn package:windows` made:
 *   node tools/windows-smoke.mjs <unpacked GameSlate-<version> folder>
 */

/* room for a loaded runner: a cold start loads every plugin into its sandbox */
const START_BUDGET_MS = 90_000;
const POLL_MS = 250;

/** Starts the unpacked folder's GameSlate (`start`: its app\GameSlate.exe, which runs the bundle
 * beside it), checks GET / is 200 with a page, and stops it. Throws naming what went wrong, with
 * the daemon's output. */
export async function smokeTest(
    dir,
    { start = [path.join(dir, 'app', 'GameSlate.exe')], port, budgetMs = START_BUDGET_MS } = {},
) {
    const listenOn = port ?? (await demoPort());
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-smoke-home-'));
    const app = path.join(dir, 'app');
    /* The zip's own choice is "all" (PLUGINS-85): left there, each CI run would download every
     * plugin before the page answered. A choice of none, in this unpacked copy, fetches nothing
     * (PLUGINS-26, 61); the zip itself is not touched. */
    fs.writeFileSync(
        path.join(dir, 'plugins-wanted.json'),
        JSON.stringify({ installId: 'smoke-test', ids: [] }),
    );
    const [command, ...args] = start;
    const child = spawn(command, args, {
        cwd: dir,
        env: {
            ...process.env,
            GAMESLATE_PORT: String(listenOn),
            GAMESLATE_WEB_DIR: path.join(app, 'web'),
            GAMESLATE_APP_DIR: dir,
            USERPROFILE: home,
            HOME: home,
            /* a disc named starts the emulator-memory reader, which loads koffi.node from beside
             * the bundle: a zip without it, or with one that isn't koffi, fails here
             * (docs/specs/windows-memory.md, WINMEM-09). No such disc: nothing is read. */
            GAMESLATE_NETCMD_DISC: path.join(home, 'no-disc.cue'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', d => (output += d));
    child.stderr.on('data', d => (output += d));
    /* 'close', not 'exit': its last output is read by then */
    const exited = new Promise(resolve => child.once('close', code => resolve(code)));
    try {
        const started = performance.now();
        while (performance.now() - started < budgetMs) {
            if (child.exitCode !== null) {
                await exited;
                throw new Error(`GameSlate exited (${child.exitCode})`);
            }
            const left = Math.max(1, Math.ceil(budgetMs - (performance.now() - started)));
            const res = await fetch(`http://127.0.0.1:${listenOn}/`, {
                signal: globalThis.AbortSignal.timeout(left),
            }).catch(() => null);
            if (res) {
                const body = await res.text();
                if (res.status !== 200) throw new Error(`GET / answered ${res.status}`);
                if (!/<html/i.test(body)) throw new Error('GET / answered 200 with no page');
                return { port: listenOn };
            }
            await new Promise(r => setTimeout(r, POLL_MS));
        }
        throw new Error(`GameSlate didn't answer on ${listenOn} in ${budgetMs / 1000} s`);
    } catch (e) {
        throw new Error(
            `${e instanceof Error ? e.message : String(e)}\n--- its output ---\n${output}`,
        );
    } finally {
        if (child.exitCode === null) child.kill();
        await exited;
        fs.rmSync(home, REMOVE_AFTER_EXIT);
    }
}

async function main() {
    const dir = process.argv[2];
    if (!dir) throw new Error('usage: node tools/windows-smoke.mjs <unpacked GameSlate folder>');
    const { port } = await smokeTest(path.resolve(dir));
    console.log(`GameSlate answered GET / with 200 on ${port}, and stopped`);
    const said = exeDescription(path.join(path.resolve(dir), 'app', 'GameSlate.exe'));
    if (said !== 'GameSlate')
        throw new Error(`Windows reads GameSlate.exe's description as "${said}", not GameSlate`);
    console.log('Windows reads GameSlate.exe as GameSlate');
}

/** A running process's image and the description Windows shows for it (Task Manager). */
export function processExe(pid) {
    const show = '$p = Get-Process -Id $env:GS_PID; $p.Path; $p.Description';
    const [image = '', description = ''] = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', show],
        { env: { ...process.env, GS_PID: String(pid) }, encoding: 'utf8' },
    )
        .trim()
        .split(/\r?\n/);
    return { image, description };
}

/** The tray's process is the folder's own GameSlate.exe, described as GameSlate (WINDOWS-27). */
export function checkOwnExe(pid, exe) {
    const { image, description } = processExe(pid);
    if (image.toLowerCase() !== exe.toLowerCase())
        throw new Error(`the tray's process ${pid} is ${image}, not ${exe}`);
    if (description !== 'GameSlate')
        throw new Error(`Windows describes the tray's process as "${description}", not GameSlate`);
    console.log(
        `ok   WINDOWS-27: the tray's process is app\\GameSlate.exe, described as GameSlate`,
    );
}

/** The description Windows shows for an exe (Task Manager, the firewall's prompt). */
export function exeDescription(exe) {
    return execFileSync(
        'powershell.exe',
        [
            '-NoProfile',
            '-Command',
            '(Get-Item -LiteralPath $env:GS_EXE).VersionInfo.FileDescription',
        ],
        { env: { ...process.env, GS_EXE: exe }, encoding: 'utf8' },
    ).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
