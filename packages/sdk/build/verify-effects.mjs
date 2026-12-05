import { execFile, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { firstBusyUdpPort, launchPrefixFor, RETROARCH_UDP_PORTS } from '../lib/host/index.js';

/*
 * The real effects of `gameslate-plugin verify` (src/host/verify.ts has the steps and their
 * tests): RetroArch started on a save state, its network commands over UDP, the daemon's state
 * over its WebSocket, and screenshots (RetroArch's own; the GameSlate page through Playwright
 * when it's installed).
 */

const STARTUP_MS = 3000;
const COMMAND_TIMEOUT_MS = 2000;

/** @param {string} specDir paths in the spec are relative to it */
export function verifyEffects(specDir, log = line => console.error(line)) {
    const at = p => path.resolve(specDir, p);
    return {
        launch: async spec => {
            await refuseBusyRetroArchPorts(spec);
            return spec.emulator ? launchEmulator(spec, at, log) : launchRetroArch(spec, at, log);
        },
        drive: (spec, args) => drive(spec, at, args),
        wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
        state: spec => nextState(spec),
        command: (spec, line) => retroArchCommand(spec.retroarch?.port ?? 55355, line),
        screenshots: spec => screenshots(spec, at, log),
    };
}

/* A RetroArch run needs its UDP ports to itself: another RetroArch still holding them would take
 * the route's presses and commands (udp-ports.ts). */
async function refuseBusyRetroArchPorts(spec) {
    const usesRetroArch = !spec.emulator || /retroarch/i.test(spec.emulator.command.join(' '));
    if (!usesRetroArch) return;
    const busy = await firstBusyUdpPort(RETROARCH_UDP_PORTS);
    if (busy !== null) {
        throw new Error(
            `UDP port ${busy} is in use (another RetroArch running?): close it before verifying`,
        );
    }
}

/* a started process, once it has run STARTUP_MS without exiting */
function started(child, stop) {
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', code =>
            reject(new Error(`the emulator exited (${code}) while starting`)),
        );
        setTimeout(() => {
            child.removeAllListeners('exit');
            resolve(stop);
        }, STARTUP_MS);
    });
}

/* The emulator's own pid: the launch wrapper's child. */
function emulatorPid(child) {
    const children = `/proc/${child.pid}/task/${child.pid}/children`;
    const pid = Number(fs.readFileSync(children, 'utf8').trim().split(/\s+/)[0]);
    if (!pid) throw new Error('the launch wrapper started no emulator');
    return pid;
}

async function launchEmulator(spec, at, log) {
    const { command, launchPrefix } = spec.emulator;
    const prefix = launchPrefixFor(launchPrefix, gameslatePath(spec, at), process.execPath);
    const [first, ...rest] = [...prefix, ...command];
    const child = spawn(first, rest, { stdio: 'ignore', cwd: at('.') });
    log(`started ${path.basename(command[0])} (pid ${child.pid})`);
    await started(child, null);
    return { pid: emulatorPid(child), stop: () => child.kill('SIGTERM') };
}

/* the spec's dist/gameslate.mjs, resolved beside the spec */
const gameslatePath = (spec, at) => (spec.gameslate ? at(spec.gameslate) : undefined);

/* a `gameslate drive` command; a frame's file goes beside the spec */
function drive(spec, at, args) {
    if (!spec.gameslate) throw new Error('steps need "gameslate": the path to dist/gameslate.mjs');
    const resolved = args[0] === 'frame' ? [args[0], args[1], at(args[2])] : args;
    return new Promise((resolve, reject) => {
        execFile(
            process.execPath,
            [at(spec.gameslate), 'drive', ...resolved],
            (err, stdout, stderr) =>
                err
                    ? reject(
                          new Error(`gameslate drive ${args[0]}: ${stderr.trim() || err.message}`),
                      )
                    : resolve(stdout),
        );
    });
}

function launchRetroArch(spec, at, log) {
    const ra = spec.retroarch;
    if (!ra) return Promise.resolve({ stop: () => undefined });
    const args = ['-L', at(ra.core), at(ra.rom), '-e', String(ra.stateSlot)];
    if (ra.config) args.push('--appendconfig', at(ra.config));
    const prefix = launchPrefixFor(ra.launchPrefix, gameslatePath(spec, at), process.execPath);
    const [first, ...rest] = [...prefix, at(ra.binary), ...args];
    const child = spawn(first, rest, { stdio: 'ignore' });
    log(`started RetroArch (pid ${child.pid}) on state slot ${ra.stateSlot}`);
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', code => reject(new Error(`RetroArch exited (${code}) while starting`)));
        setTimeout(() => {
            child.removeAllListeners('exit');
            resolve({ stop: () => child.kill('SIGTERM') });
        }, STARTUP_MS);
    });
}

/* the daemon's next full state for the spec's game */
function nextState(spec) {
    return new Promise((resolve, reject) => {
        const ws = new globalThis.WebSocket(spec.daemon.url);
        const timer = setTimeout(() => {
            ws.close();
            reject(
                new Error(
                    `no state for ${spec.game} from ${spec.daemon.url} in ${spec.timeoutMs} ms`,
                ),
            );
        }, spec.timeoutMs);
        ws.addEventListener('error', () => {
            clearTimeout(timer);
            reject(new Error(`can't reach the daemon at ${spec.daemon.url}`));
        });
        ws.addEventListener('message', event => {
            const m = JSON.parse(String(event.data));
            if (m.type !== 'state:full' || m.gameId !== spec.game || !m.state) return;
            clearTimeout(timer);
            ws.close();
            resolve(m.state);
        });
    });
}

/* one RetroArch network command and its reply */
function retroArchCommand(port, line) {
    return new Promise((resolve, reject) => {
        const socket = dgram.createSocket('udp4');
        const timer = setTimeout(() => {
            socket.close();
            reject(
                new Error(`RetroArch didn't answer "${line}" (network commands on, port ${port}?)`),
            );
        }, COMMAND_TIMEOUT_MS);
        socket.once('message', reply => {
            clearTimeout(timer);
            socket.close();
            resolve(String(reply));
        });
        socket.send(line, port, '127.0.0.1');
    });
}

async function screenshots(spec, at, log) {
    const files = [];
    if (spec.retroarch) {
        /* no reply: the file goes to RetroArch's screenshot_directory */
        const socket = dgram.createSocket('udp4');
        await new Promise(resolve =>
            socket.send('SCREENSHOT', spec.retroarch.port, '127.0.0.1', resolve),
        );
        socket.close();
        files.push("(RetroArch's screenshot directory)");
    }
    if (spec.ui) {
        const playwright = await import('playwright').catch(() => null);
        if (!playwright) {
            log('Playwright is not installed: no screenshot of the GameSlate page');
            return files;
        }
        const browser = await playwright.chromium.launch();
        try {
            /* a phone's viewport: the app is laid out for one */
            const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
            await page.goto(spec.ui.url);
            await page.waitForTimeout(2000);
            if (spec.ui.tabs.length === 0) {
                const file = at(`verify-${spec.game}-ui.png`);
                await page.screenshot({ path: file });
                files.push(file);
            }
            for (const tab of spec.ui.tabs) {
                const button = page.locator(`.fm-tab:has-text(${JSON.stringify(tab)})`);
                if ((await button.count()) === 0) {
                    log(`the GameSlate page has no "${tab}" tab for ${spec.game}`);
                    continue;
                }
                await button.first().click();
                await page.waitForTimeout(2500);
                const file = at(`verify-${spec.game}-${tab.toLowerCase()}.png`);
                await page.screenshot({ path: file });
                files.push(file);
            }
        } finally {
            await browser.close();
        }
    }
    return files;
}
