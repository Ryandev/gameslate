import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    startTray,
    STATUS_UNKNOWN,
    trayWindowTitle,
    type TrayOptions,
    type TrayThread,
} from './tray.js';
import { readStatus, TrayCommands, type TrayCommand } from './menu.js';
import { WM_CLOSE, WM_NOT_RESTARTED, WM_PAIRING_NOT_RESET } from './window.js';
import { isTrayWorker, type TrayWorkerData } from './worker.js';

/*
 * The daemon's side of the tray (docs/specs/windows-tray.md): its thread is a fake that emits what
 * the real one posts, so what the daemon does with each message, and how it closes the thread,
 * is tested on Linux.
 */

class FakeThread extends EventEmitter implements TrayThread {
    terminated = false;
    terminate() {
        this.terminated = true;
        this.emit('exit', 1);
        return Promise.resolve(1);
    }
}

function trayWith(over: Partial<TrayOptions> = {}) {
    const thread = new FakeThread();
    const logs: string[] = [];
    const ran: TrayCommand[] = [];
    const posted: string[] = [];
    let data: TrayWorkerData | null = null;
    let status = 'Waiting for a game';
    const tray = startTray({
        entryFile: '/home/user/Mabel/app/mabel.mjs',
        koffiPath: '/home/user/Mabel/app/koffi.node',
        iconPath: '/home/user/Mabel/app/mabel.ico',
        port: 4397,
        status: () => status,
        commands: new TrayCommands({
            openPage: () => ran.push('open'),
            connect: () => ran.push('connect'),
            factoryReset: () => ran.push('factory-reset'),
            restart: () => ran.push('restart'),
            quit: () => ran.push('quit'),
            log: () => {},
        }),
        postMessage: () => (hwnd, message) => {
            posted.push(`${hwnd} ${message}`);
            if (message === WM_CLOSE) setImmediate(() => thread.emit('exit', 0));
            return true;
        },
        log: line => logs.push(line),
        startThread: (_file, d) => {
            data = d;
            return thread;
        },
        ...over,
    });
    return {
        tray,
        thread,
        logs,
        ran,
        posted,
        data: () => {
            if (!data) throw new Error('no thread started');
            return data;
        },
        setStatus: (s: string) => (status = s),
    };
}

afterEach(() => {
    vi.useRealTimers();
});

describe('startTray', () => {
    it("TRAY-12: starts the tray's thread with koffi, the icon and a window title naming the port", () => {
        const t = trayWith();
        expect(t.data()).toMatchObject({
            kind: 'mabel-tray',
            koffiPath: '/home/user/Mabel/app/koffi.node',
            iconPath: '/home/user/Mabel/app/mabel.ico',
            title: 'Mabel on port 4397',
            tip: 'Mabel',
        });
        expect(trayWindowTitle(4310)).toBe('Mabel on port 4310');
    });

    it('TRAY-04: keeps the status line current for the menu, every second', () => {
        vi.useFakeTimers();
        const t = trayWith();
        expect(readStatus(t.data().status)).toBe('Waiting for a game');
        t.setStatus('Watching Castlevania: Symphony of the Night');
        vi.advanceTimersByTime(1000);
        expect(readStatus(t.data().status)).toBe('Watching Castlevania: Symphony of the Night');
    });

    it("TRAY-04, TRAY-09: a status that throws is logged once, the menu says it's unknown (never the old line), and Mabel runs on", () => {
        vi.useFakeTimers();
        let calls = 0;
        const status = vi.fn(() => {
            if (++calls === 1) return 'Watching Castlevania: Symphony of the Night';
            throw new Error('no loaded plugin lists the game x');
        });
        const broken = trayWith({ status });
        expect(readStatus(broken.data().status)).toBe(
            'Watching Castlevania: Symphony of the Night',
        );
        vi.advanceTimersByTime(3000);
        expect(status).toHaveBeenCalledTimes(4);
        expect(readStatus(broken.data().status)).toBe(STATUS_UNKNOWN);
        expect(broken.logs).toEqual(['[tray] no status line: no loaded plugin lists the game x']);
    });

    it("TRAY-05, TRAY-06, TRAY-12, TRAY-13: runs the commands the tray's thread posts, and logs its lines", () => {
        const t = trayWith();
        t.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
        t.thread.emit('message', { type: 'command', command: 'open' });
        t.thread.emit('message', { type: 'log', line: '[tray] hello' });
        t.thread.emit('message', { type: 'command', command: 'factory-reset' });
        t.thread.emit('message', { type: 'command', command: 'quit' });
        expect(t.ran).toEqual(['open', 'factory-reset', 'quit']);
        expect(t.logs).toEqual(['[tray] Mabel is in the tray', '[tray] hello']);
    });

    describe('TRAY-13: a Factory reset the player said Yes to', () => {
        const failing = () =>
            new TrayCommands({
                openPage: () => {},
                connect: () => {},
                factoryReset: () => {
                    throw new Error('EACCES: pairing.json');
                },
                restart: () => {},
                quit: () => {},
                log: () => {},
            });

        it("that fails is told to the tray's window, which shows it; one that's done isn't", () => {
            const done = trayWith();
            done.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
            done.thread.emit('message', { type: 'command', command: 'factory-reset' });
            expect(done.ran).toEqual(['factory-reset']);
            expect(done.posted).toEqual([]);

            const failed = trayWith({ commands: failing() });
            failed.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
            failed.thread.emit('message', { type: 'command', command: 'factory-reset' });
            expect(failed.posted).toEqual([`4660 ${WM_PAIRING_NOT_RESET}`]);
            expect(failed.logs).toEqual(['[tray] Mabel is in the tray']);
        });

        it('STEAMENTRY-31: a Restart that is refused is told to the window the same way', () => {
            const refusing = new TrayCommands({
                openPage: () => {},
                connect: () => {},
                factoryReset: () => {},
                restart: refused => refused('too-soon'),
                quit: () => {},
                log: () => {},
            });
            const t = trayWith({ commands: refusing });
            t.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
            t.thread.emit('message', { type: 'command', command: 'restart' });
            expect(t.posted).toEqual([`4660 ${WM_NOT_RESTARTED}`]);
        });

        it("that fails before the tray's window is up is said in the log as that", () => {
            const early = trayWith({ commands: failing() });
            early.thread.emit('message', { type: 'command', command: 'factory-reset' });
            expect(early.posted).toEqual([]);
            expect(early.logs).toEqual([
                "[tray] the tray's window isn't up: it can't say Factory reset failed",
            ]);
        });

        it("that fails, where Windows won't pass the message, is said in the log", () => {
            const refused = trayWith({ commands: failing(), postMessage: () => () => false });
            refused.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: false });
            refused.thread.emit('message', { type: 'command', command: 'factory-reset' });
            expect(refused.logs).toEqual([
                "[tray] Windows didn't pass the tray's window that Factory reset failed",
            ]);

            const unbound = trayWith({
                commands: failing(),
                postMessage: () => {
                    throw new Error("koffi couldn't load");
                },
            });
            unbound.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: false });
            unbound.thread.emit('message', { type: 'command', command: 'factory-reset' });
            expect(unbound.logs).toEqual([
                "[tray] koffi couldn't load: the tray can't say Factory reset failed",
            ]);
        });
    });

    it('TRAY-09: an unknown command or a malformed message is logged, not run', () => {
        const t = trayWith();
        t.thread.emit('message', { type: 'command', command: 'format-c' });
        t.thread.emit('message', { type: 'ready', hwnd: 'zz', iconShown: true });
        expect(t.ran).toEqual([]);
        expect(t.logs[0]).toMatch(
            /^\[tray\] the tray's thread sent \{"type":"command","command":"format-c"\}/,
        );
        expect(t.logs[1]).toMatch(/^\[tray\] the tray's thread sent \{"type":"ready","hwnd":"zz"/);
    });

    it("TRAY-09: a tray that can't be made is logged with where to open Mabel, and nothing throws", () => {
        const t = trayWith();
        t.thread.emit('error', new Error("Windows couldn't load the tray icon x (error 2)"));
        expect(t.logs).toEqual([
            "[tray] Mabel has no tray icon: Windows couldn't load the tray icon x (error 2). It runs on; open it at http://localhost:4397",
        ]);
    });

    it('TRAY-06: stop posts WM_CLOSE to the window and waits for the thread to end', async () => {
        const t = trayWith();
        t.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
        await t.tray.stop();
        expect(t.posted).toEqual([`4660 ${WM_CLOSE}`]);
        expect(t.thread.terminated).toBe(false);
    });

    it("TRAY-06, TRAY-09: a close that can't be posted (koffi refused) ends the thread, said, and stop still resolves", async () => {
        const t = trayWith({
            postMessage: () => {
                throw new Error("koffi.node isn't koffi's native module");
            },
        });
        t.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
        await t.tray.stop();
        expect(t.thread.terminated).toBe(true);
        expect(t.logs.at(-1)).toBe(
            "[tray] koffi.node isn't koffi's native module: ended its thread",
        );
    });

    it('TRAY-06: a thread that never made its window is ended outright', async () => {
        const t = trayWith();
        await t.tray.stop();
        expect(t.posted).toEqual([]);
        expect(t.thread.terminated).toBe(true);
    });

    it("TRAY-06: a thread that doesn't close in time is ended, and said", async () => {
        vi.useFakeTimers();
        const t = trayWith({ postMessage: () => () => true });
        t.thread.emit('message', { type: 'ready', hwnd: '4660', iconShown: true });
        const stopped = t.tray.stop();
        await vi.advanceTimersByTimeAsync(3000);
        await stopped;
        expect(t.thread.terminated).toBe(true);
        expect(t.logs.at(-1)).toBe("[tray] the tray's thread didn't close: ended it");
    });
});

describe("the tray's thread", () => {
    it("TRAY-08: is a worker thread of its own, given the tray's data, whose posts reach the daemon", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-tray-thread-'));
        const entry = path.join(dir, 'entry.mjs');
        fs.writeFileSync(
            entry,
            `import { isMainThread, parentPort, workerData } from 'node:worker_threads';
parentPort.postMessage({ type: 'log', line: \`\${isMainThread ? 'main' : 'worker'} \${workerData.kind} \${workerData.title}\` });`,
        );
        const logs: string[] = [];
        try {
            const tray = startTray({
                entryFile: entry,
                koffiPath: '/home/user/Mabel/app/koffi.node',
                iconPath: '/home/user/Mabel/app/mabel.ico',
                port: 4397,
                status: () => 'Waiting for a game',
                commands: new TrayCommands({
                    openPage: () => {},
                    connect: () => {},
                    factoryReset: () => {},
                    restart: () => {},
                    quit: () => {},
                    log: () => {},
                }),
                postMessage: () => () => true,
                log: line => logs.push(line),
            });
            /* room for a loaded machine to start a thread, not a budget */
            await vi.waitFor(() => expect(logs).toEqual(['worker mabel-tray Mabel on port 4397']), {
                timeout: 30_000,
            });
            await tray.stop();
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('TRAY-08: the bundle runs the tray for its data and nothing else', () => {
        expect(isTrayWorker({ kind: 'mabel-tray' })).toBe(true);
        expect(isTrayWorker({ kind: 'asset-builder' })).toBe(false);
        expect(isTrayWorker(undefined)).toBe(false);
    });
});
