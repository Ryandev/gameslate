#!/usr/bin/env node
/*
 * Drives GameSlate's tray icon on Windows from outside, as a click would (docs/specs/windows-tray.md,
 * TRAY-12): finds its hidden window by class and title (the port tells two GameSlates apart),
 * opens its right-click menu and reads it back, then posts its menu commands and checks what they
 * did: Restart leaves one GameSlate listening on the port, a new process; Quit leaves none, and no
 * window. Run by CI's Windows job on the unpacked zip, and by hand on a laptop:
 *   node tools/windows-tray-check.mjs --koffi <koffi.node> --port <n|auto> [--start <unpacked folder>
 *     --home <folder>] [--status "<status line>"] menu restart quit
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
import { bindUser32, ICON_ID, listenersOn } from './windows-tray-user32.mjs';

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

function startGameSlate(dir, port, home) {
    const child = spawn(
        path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'),
        ['/d', '/s', '/c', `""${path.join(dir, 'GameSlate.cmd')}""`],
        {
            windowsVerbatimArguments: true,
            stdio: 'ignore',
            env: {
                ...process.env,
                GAMESLATE_PORT: String(port),
                GAMESLATE_OPEN_PAGE: '0',
                USERPROFILE: home,
                HOME: home,
            },
        },
    );
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', code =>
            code === 0 ? resolve() : reject(new Error(`GameSlate.cmd exited ${code}`)),
        );
    });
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

    const icon = u.iconRect(hwnd);
    if (!icon)
        throw new Error("Explorer has no rectangle for GameSlate's icon: it isn't in the tray");
    const x = Math.trunc((icon.left + icon.right) / 2);
    const y = Math.trunc((icon.top + icon.bottom) / 2);
    const at = await menuRectFor(u, hwnd, x, y);
    const said = `icon ${JSON.stringify(icon)}, clicked at ${x},${y}, menu ${JSON.stringify(at)}`;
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

function checkExit(dir, koffiPath) {
    const app = path.join(dir, 'app');
    const r = spawnSync(
        path.join(app, 'node', 'node.exe'),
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
    }
    const on = { u, title, port: o.port };
    for (const step of o.steps) hwnd = await runStep(on, o, step, hwnd);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch(e => {
        console.error(`FAIL ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    });
}
