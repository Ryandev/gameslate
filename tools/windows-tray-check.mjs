#!/usr/bin/env node
/*
 * Drives GameSlate's tray icon on Windows from outside, as a click would (docs/specs/windows-tray.md,
 * TRAY-12): finds its hidden window by class and title (the port tells two GameSlates apart),
 * opens its right-click menu and reads it back, then posts its menu commands and checks what they
 * did: Restart leaves one GameSlate listening on the port, a new process; Quit leaves none, and no
 * window. Run by CI's Windows job on the unpacked zip, and by hand on a laptop:
 *   node tools/windows-tray-check.mjs --koffi <koffi.node> --port <n|auto> [--start <unpacked folder>
 *     --home <folder>] [--status "<status line>"] menu restart second quit held
 * With --start it runs the folder's GameSlate.cmd (as a double-click does) with that home folder
 * and GAMESLATE_OPEN_PAGE=0, so no browser opens. Never touches another GameSlate: only the
 * window for its port, and only the processes it started stop.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { pinnedNodeExe } from './package-windows-tester.mjs';
import { checkOwnExe } from './windows-smoke.mjs';
import { bindUser32, ICON_ID, listenersOn } from './windows-tray-user32.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRAY_CLASS = 'GameSlateTray';
/* room for a loaded runner: a cold start loads every plugin into its sandbox */
const WAIT_MS = 120_000;
const POLL_MS = 250;
const WM_KEYDOWN = 0x0100;
const WM_COMMAND = 0x0111;
const WM_CONTEXTMENU = 0x007b;
const WM_CANCELMODE = 0x001f;
const VK_ESCAPE = 0x1b;
const VK_RETURN = 0x0d;
const VK_DOWN = 0x28;
/* tray-window.ts: WM_APP + 1, and the menu's ids (tray-menu.ts) */
const WM_TRAY = 0x8000 + 1;
const MENU_IDS = { open: 1, restart: 2, quit: 3 };

async function waitFor(what, check, ms = WAIT_MS) {
    const started = performance.now();
    for (;;) {
        const got = check();
        if (got) return got;
        if (performance.now() - started > ms) throw new Error(`${what}: not in ${ms / 1000} s`);
        await new Promise(r => setTimeout(r, POLL_MS));
    }
}

function parseArgs(argv) {
    const o = { steps: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (['--koffi', '--port', '--start', '--home', '--status', '--dir'].includes(a)) {
            o[a.slice(2)] = argv[++i];
        } else o.steps.push(a);
    }
    if (!o.koffi || !o.port) throw new Error('usage: --koffi <koffi.node> --port <n|auto> [steps]');
    return o;
}

/* a port the system says is free now, for --port auto */
async function freePort() {
    const server = net.createServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    await new Promise(r => server.close(r));
    return String(port);
}

function runLauncher(dir, port, home) {
    return spawn(
        path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'),
        ['/d', '/s', '/c', `""${path.join(dir, 'GameSlate.cmd')}""`],
        {
            windowsVerbatimArguments: true,
            /* stdin from nowhere: a `pause` in the launcher returns at once */
            stdio: ['ignore', 'pipe', 'pipe'],
            env: {
                ...process.env,
                GAMESLATE_PORT: String(port),
                GAMESLATE_OPEN_PAGE: '0',
                USERPROFILE: home,
                HOME: home,
            },
        },
    );
}

/* GameSlate.cmd run to its end, as a double-click does: its exit code and what its window said */
function launcherRun(dir, port, home) {
    const child = runLauncher(dir, port, home);
    let said = '';
    child.stdout.on('data', d => (said += d));
    child.stderr.on('data', d => (said += d));
    /* on exit, not close: the hidden copy `start` makes inherits the pipes and outlives it */
    const ended = Promise.all(
        [child.stdout, child.stderr].map(s => new Promise(r => s.once('end', r))),
    );
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', async code => {
            await Promise.race([ended, new Promise(r => setTimeout(r, 2000))]);
            child.stdout.destroy();
            child.stderr.destroy();
            resolve({ code, said });
        });
    });
}

async function startGameSlate(dir, port, home) {
    const { code, said } = await launcherRun(dir, port, home);
    if (code !== 0) throw new Error(`GameSlate.cmd exited ${code}: ${said}`);
}

const startsIn = log => fs.readFileSync(log, 'utf8').split('GameSlate is starting (').length - 1;

/* GameSlate.cmd double-clicked again while GameSlate runs: it names the running one (CI sets
 * GAMESLATE_OPEN_PAGE=0, so no browser) and starts nothing: the same process alone listens, the
 * same tray window, and no new start in GameSlate.log */
async function checkSecond({ u, title, port }, o, hwnd) {
    const { pid } = u.pidOf(hwnd);
    const dir = path.resolve(o.start);
    const log = path.join(dir, 'GameSlate.log');
    const starts = startsIn(log);
    const { code, said } = await launcherRun(dir, port, path.resolve(o.home));
    if (code !== 0 || !said.includes(`GameSlate is already running on port ${port}`)) {
        throw new Error(`TRAY-14: a second GameSlate.cmd exited ${code}, saying: ${said}`);
    }
    /* a hidden copy started by mistake would show within this */
    await new Promise(r => setTimeout(r, 5000));
    const listening = listenersOn(port);
    const window = u.findWindow(TRAY_CLASS, title);
    if (JSON.stringify(listening) !== JSON.stringify([pid]) || u.pidOf(window).pid !== pid) {
        throw new Error(
            `TRAY-14: after a second GameSlate.cmd, ${port} is listened on by ${listening}, the tray is ${u.pidOf(window).pid}, not only ${pid}`,
        );
    }
    if (startsIn(log) !== starts)
        throw new Error('TRAY-14: a second GameSlate.cmd started GameSlate again (GameSlate.log)');
    console.log(
        `ok   TRAY-14: a second GameSlate.cmd named the running GameSlate and started nothing: ${pid} alone listens on ${port}, one tray window`,
    );
    return hwnd;
}

/* GameSlate.cmd on a port another program holds: its window says so and it stops, starting
 * nothing, and GameSlate.log says it too */
async function checkHeld(o, u) {
    const dir = path.resolve(o.start ?? o.dir);
    const sockets = [];
    const held = net.createServer(socket => sockets.push(socket.end('not GameSlate\r\n')));
    await new Promise(r => held.listen(0, '127.0.0.1', r));
    const { port } = held.address();
    try {
        const { code, said } = await launcherRun(dir, port, path.resolve(o.home));
        const want = `another program holds its port, ${port}`;
        /* `pause`'s own prompt is in Windows' language: the exit code and the message tell the branch */
        if (code !== 1 || !said.includes(want)) {
            throw new Error(
                `TRAY-14: GameSlate.cmd on a held port exited ${code}, saying: ${said}`,
            );
        }
        if (!fs.readFileSync(path.join(dir, 'GameSlate.log'), 'utf8').includes(want)) {
            throw new Error("TRAY-14: GameSlate.log doesn't say the port is held");
        }
        if (u.findWindow(TRAY_CLASS, `GameSlate on port ${port}`) !== 0n) {
            throw new Error('TRAY-14: GameSlate started its tray on a held port');
        }
        console.log(
            `ok   TRAY-14: GameSlate.cmd on a held port (${port}) said so, in its window and the log, and started nothing`,
        );
    } finally {
        /* close waits for every connection: one left open ended Node at 0 here (until 2026-12-18) */
        for (const socket of sockets) socket.destroy();
        await new Promise(r => held.close(r));
    }
}

/* the menu as a right-click opens it, read back, then closed unchosen; opened again while its
 * status line isn't `status` yet (a game is found a few seconds after a start) */
async function checkMenu(u, hwnd, status) {
    const started = performance.now();
    for (;;) {
        try {
            return await readMenu(u, hwnd, status);
        } catch (e) {
            if (!(e instanceof StatusNotYet) || performance.now() - started > WAIT_MS) throw e;
            await new Promise(r => setTimeout(r, 2000));
        }
    }
}

class StatusNotYet extends Error {}

async function readMenu(u, hwnd, status) {
    const { thread } = u.pidOf(hwnd);
    /* NOTIFYICON_VERSION_4: the event in lParam's low word, the click's position in wParam */
    u.post(hwnd, WM_TRAY, (200n << 16n) | 200n, BigInt(WM_CONTEXTMENU));
    const [menu] = await waitFor(
        'the right-click menu',
        () => {
            const open = u.menusOf(thread);
            return open.length ? open : null;
        },
        10_000,
    );
    const items = u.menuItems(menu);
    u.post(menu, WM_KEYDOWN, BigInt(VK_ESCAPE), 0n);
    u.post(hwnd, WM_CANCELMODE, 0n, 0n);
    await waitFor('the menu to close', () => u.menusOf(thread).length === 0, 10_000);
    const want = [
        { label: status, separator: false, grayed: true, isDefault: false },
        /* Windows reports a separator as grayed too */
        { label: '', separator: true, grayed: true, isDefault: false },
        { label: 'Open GameSlate', separator: false, grayed: false, isDefault: true },
        { label: 'Restart GameSlate', separator: false, grayed: false, isDefault: false },
        { label: 'Quit GameSlate', separator: false, grayed: false, isDefault: false },
    ];
    if (status === undefined) want[0].label = items[0]?.label;
    const rest = list => JSON.stringify(list.slice(1));
    if (rest(items) === rest(want) && items[0]?.label !== want[0].label) {
        throw new StatusNotYet(`the status line reads "${items[0]?.label}"`);
    }
    if (JSON.stringify(items) !== JSON.stringify(want)) {
        throw new Error(`the menu reads ${JSON.stringify(items)}, not ${JSON.stringify(want)}`);
    }
    console.log(`ok   TRAY-03: the menu reads: ${items.map(i => i.label || '---').join(' | ')}`);
}

/* The menu opened for a right-click Explorer reports at x,y (NOTIFYICON_VERSION_4: the point in
 * wParam, in physical pixels); its rectangle, then closed. */
async function menuRectFor(u, hwnd, x, y) {
    const { thread } = u.pidOf(hwnd);
    const anchor = (BigInt(y & 0xffff) << 16n) | BigInt(x & 0xffff);
    u.post(hwnd, WM_TRAY, anchor, (BigInt(ICON_ID) << 16n) | BigInt(WM_CONTEXTMENU));
    const [menu] = await waitFor(
        'the right-click menu',
        () => {
            const open = u.menusOf(thread);
            return open.length ? open : null;
        },
        10_000,
    );
    const at = u.windowRect(menu);
    u.post(menu, WM_KEYDOWN, BigInt(VK_ESCAPE), 0n);
    u.post(hwnd, WM_CANCELMODE, 0n, 0n);
    await waitFor('the menu to close', () => u.menusOf(thread).length === 0, 10_000);
    if (!at) throw new Error("Windows gave no rectangle for the tray's menu");
    return at;
}

/* Explorer's rectangle for the icon. Windows 10 and Server 2022 put a new icon among those under
 * the taskbar's ^ button, where it has none while they're out of sight: the button is clicked to
 * show them (and clicked again by the caller once it's done). */
async function visibleIconRect(u, hwnd) {
    const shown = u.iconRect(hwnd);
    if (shown) return { icon: shown, overflow: false };
    if (!u.clickOverflowButton()) {
        throw new Error(
            "Explorer has no rectangle for GameSlate's icon, and the taskbar has no ^ button to show it",
        );
    }
    const icon = await waitFor(
        "Explorer's rectangle for GameSlate's icon under the ^ button",
        () => u.iconRect(hwnd),
        10_000,
    );
    return { icon, overflow: true };
}

/* The menu opens where Explorer says the click was, on a scaled screen too. A point mid-screen,
 * where the menu fits, must be its bottom-left corner exactly: a thread that takes Explorer's
 * physical pixels for scaled ones puts it 1.5 times as far out on a 150% screen, clamped into the
 * bottom-right corner (the maintainer's report, 2026-12-18). Then the icon's own centre, from
 * Explorer's rectangle for it: the menu starts or ends there, or meets the screen's right edge
 * when it can't fit either way. */
async function checkMenuAtIcon(u, hwnd) {
    const screen = u.screenSize();
    const mid = { x: Math.trunc(screen.width / 2), y: Math.trunc(screen.height / 2) };
    const atMid = await menuRectFor(u, hwnd, mid.x, mid.y);
    const midSaid = `clicked at ${mid.x},${mid.y}, menu ${JSON.stringify(atMid)}`;
    if (atMid.left !== mid.x || atMid.bottom !== mid.y) {
        throw new Error(`TRAY-03: the menu opened away from the click: ${midSaid}`);
    }
    console.log(`ok   TRAY-03: the menu opens at the click: ${midSaid}`);

    const { icon, overflow } = await visibleIconRect(u, hwnd);
    const x = Math.trunc((icon.left + icon.right) / 2);
    const y = Math.trunc((icon.top + icon.bottom) / 2);
    const at = await menuRectFor(u, hwnd, x, y);
    if (overflow && u.iconRect(hwnd)) u.clickOverflowButton();
    const where = overflow ? ' (in the icons under the ^ button, opened for the check)' : '';
    const said = `icon ${JSON.stringify(icon)}${where}, clicked at ${x},${y}, menu ${JSON.stringify(at)}`;
    if (at.left !== x && at.right !== x && at.right !== screen.width) {
        throw new Error(`TRAY-03: the menu opened away from the icon: ${said}`);
    }
    const hidden =
        y >= screen.height ? ' (the taskbar hides itself: the icon is below the screen)' : '';
    console.log(`ok   TRAY-03: the menu opens at the icon: ${said}${hidden}`);
}

/* Restart chosen in the open menu with the keyboard, as a click chooses it: the choice comes
 * back from TrackPopupMenu, not as a WM_COMMAND */
async function chooseRestartInMenu(u, hwnd) {
    const { thread } = u.pidOf(hwnd);
    u.post(hwnd, WM_TRAY, (200n << 16n) | 200n, BigInt(WM_CONTEXTMENU));
    const [menu] = await waitFor(
        'the right-click menu',
        () => {
            const open = u.menusOf(thread);
            return open.length ? open : null;
        },
        10_000,
    );
    const at = u.menuItems(menu).findIndex(i => i.label === 'Restart GameSlate');
    if (at < 0) throw new Error('the menu has no Restart GameSlate');
    /* the first Down lights the first line, and Down passes over the separator, as a player's
     * arrow keys do (measured on Windows 11) */
    for (let i = 0; i < at; i++) u.post(menu, WM_KEYDOWN, BigInt(VK_DOWN), 0n);
    u.post(menu, WM_KEYDOWN, BigInt(VK_RETURN), 0n);
}

async function checkRestart({ u, title, port }, hwnd, how) {
    const before = u.pidOf(hwnd).pid;
    if (how === 'menu') await chooseRestartInMenu(u, hwnd);
    else u.post(hwnd, WM_COMMAND, BigInt(MENU_IDS.restart), 0n);
    const next = await waitFor('a new tray window after Restart', () => {
        const h = u.findWindow(TRAY_CLASS, title);
        return h !== 0n && u.pidOf(h).pid !== before ? h : null;
    });
    const after = u.pidOf(next).pid;
    const listening = await waitFor(`GameSlate listening on ${port} again`, () => {
        const l = listenersOn(port);
        return l.length ? l : null;
    });
    if (JSON.stringify(listening) !== JSON.stringify([after])) {
        throw new Error(`after Restart, ${port} is listened on by ${listening}, not only ${after}`);
    }
    console.log(
        `ok   TRAY-05: Restart (${how === 'menu' ? 'chosen in the menu' : 'posted'}): process ${before} stopped, ${after} alone listens on ${port}`,
    );
    return next;
}

async function checkQuit({ u, title, port }, hwnd) {
    const { pid } = u.pidOf(hwnd);
    u.post(hwnd, WM_COMMAND, BigInt(MENU_IDS.quit), 0n);
    await waitFor('the tray window to go', () => u.findWindow(TRAY_CLASS, title) === 0n);
    await waitFor(`nothing listening on ${port}`, () => listenersOn(port).length === 0);
    await waitFor(`process ${pid} to exit`, () => {
        try {
            process.kill(pid, 0);
            return false;
        } catch (e) {
            if (e.code === 'ESRCH') return true;
            throw e;
        }
    });
    console.log(`ok   TRAY-06: Quit: process ${pid} exited, nothing listens on ${port}, no window`);
}

/* a thread that runs the tray, in a Node that then exits at once: Node can't end a thread
 * waiting inside GetMessageW, so without the tray's heartbeat this exit would never finish */
const EXIT_SCRIPT = `
import { Worker } from 'node:worker_threads';
const [bundle, koffiPath, iconPath] = process.argv.slice(1);
const worker = new Worker(bundle, {
    execArgv: [],
    workerData: { kind: 'gameslate-tray', koffiPath, iconPath, title: 'GameSlate exit check',
        tip: 'GameSlate', status: new SharedArrayBuffer(516) },
});
worker.on('message', m => { if (m.type === 'ready') process.exit(0); });
worker.on('error', e => { console.error(e); process.exit(2); });
`;
/* room for a loaded runner to start the bundle; the exit itself takes a heartbeat (0.5 s) */
const EXIT_WAIT_MS = 60_000;

/* in the pinned node.exe GameSlate.exe is made from: that exe runs only its own script */
function checkExit(dir, koffiPath) {
    const app = path.join(dir, 'app');
    const node = pinnedNodeExe(REPO);
    try {
        const r = spawnSync(
            node,
            [
                '--input-type=module',
                '-e',
                EXIT_SCRIPT,
                path.join(app, 'gameslate.mjs'),
                koffiPath,
                path.join(app, 'gameslate.ico'),
            ],
            { encoding: 'utf8', timeout: EXIT_WAIT_MS, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (r.error || r.status !== 0) {
            throw new Error(
                `a Node with the tray up didn't exit (${r.error?.message ?? `exit ${r.status}`}): ${r.stderr}`,
            );
        }
    } finally {
        fs.rmSync(path.dirname(node), { recursive: true, force: true });
    }
    console.log('ok   TRAY-06: a Node with the tray up exits when it exits (crash, stop)');
}

/* one step; the tray's window after it (a Restart makes a new one) */
async function runStep(on, o, step, hwnd) {
    switch (step) {
        case 'menu':
            await checkMenu(on.u, hwnd, o.status);
            return hwnd;
        case 'restart':
            return checkRestart(on, hwnd, 'post');
        case 'menu-at-icon':
            await checkMenuAtIcon(on.u, hwnd);
            return hwnd;
        case 'menu-restart':
            return checkRestart(on, hwnd, 'menu');
        case 'quit':
            await checkQuit(on, hwnd);
            return hwnd;
        case 'second':
            return checkSecond(on, o, hwnd);
        case 'held':
            await checkHeld(o, on.u);
            return hwnd;
        case 'exit':
            checkExit(path.resolve(o.start ?? o.dir), path.resolve(o.koffi));
            return hwnd;
        default:
            throw new Error(`no step ${step}`);
    }
}

async function main() {
    if (process.platform !== 'win32') throw new Error('runs on Windows only');
    const o = parseArgs(process.argv.slice(2));
    if (o.port === 'auto') o.port = await freePort();
    const u = bindUser32(path.resolve(o.koffi));
    const title = `GameSlate on port ${o.port}`;
    if (o.start) {
        if (!o.home) throw new Error('--start needs --home <folder>');
        await startGameSlate(path.resolve(o.start), o.port, path.resolve(o.home));
        console.log('ok   TRAY-01: GameSlate.cmd returned, leaving GameSlate running hidden');
    }
    if (!o.start && o.steps.length > 0 && o.steps.every(step => step === 'exit')) {
        checkExit(path.resolve(o.dir), path.resolve(o.koffi));
        process.exitCode = 0;
        return;
    }
    let hwnd = await waitFor(`the tray window "${title}"`, () => {
        const h = u.findWindow(TRAY_CLASS, title);
        return h !== 0n ? h : null;
    });
    console.log(`ok   TRAY-02: the tray window is there (process ${u.pidOf(hwnd).pid})`);
    if (o.start) {
        /* the icon itself: Shell_NotifyIconW's own answer, which the daemon logs */
        const log = path.join(path.resolve(o.start), 'GameSlate.log');
        await waitFor('"[tray] GameSlate is in the tray" in GameSlate.log', () =>
            fs.readFileSync(log, 'utf8').includes('[tray] GameSlate is in the tray'),
        );
        console.log('ok   TRAY-02: Windows put the icon in the tray (GameSlate.log)');
        checkOwnExe(u.pidOf(hwnd).pid, path.join(path.resolve(o.start), 'app', 'GameSlate.exe'));
    }
    const on = { u, title, port: o.port };
    for (const step of o.steps) hwnd = await runStep(on, o, step, hwnd);
    process.exitCode = 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exitCode = 1; /* kept if a promise never settles: a check that stops early fails */
    main().catch(e => {
        console.error(`FAIL ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    });
}
