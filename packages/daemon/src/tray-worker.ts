import { parentPort } from 'node:worker_threads';
import { z } from 'zod';
import { loadKoffi } from '@gameslate/sources';
import { readStatus, TRAY_COMMANDS } from './tray-menu.js';
import { bindTrayHost, type TrayHost } from './tray-user32.js';
import { TrayWindow, WM_TRAY } from './tray-window.js';
import { guard } from '@gameslate/sdk';

/*
 * The tray's own thread (docs/specs/windows-tray.md, TRAY-08): it owns the hidden window and runs
 * Windows' message loop, which blocks in GetMessageW between clicks, so the daemon's event loop
 * never waits on it, nor on a menu held open (TrackPopupMenu runs a loop of its own). It reads the
 * status line from a shared buffer and posts the commands chosen to the daemon's thread.
 */

const TRAY_KIND = 'gameslate-tray';

/** What the daemon's thread gives the tray's: `title` is the hidden window's (a check finds it
 * by FindWindowW), `status` the line the daemon's thread writes (writeStatus). */
const TrayWorkerDataSchema = z.object({
    kind: z.literal(TRAY_KIND),
    koffiPath: z.string(),
    iconPath: z.string(),
    title: z.string(),
    tip: z.string(),
    status: z.instanceof(SharedArrayBuffer),
});
export type TrayWorkerData = z.infer<typeof TrayWorkerDataSchema>;

export const trayWorkerData = (data: Omit<TrayWorkerData, 'kind'>): TrayWorkerData => ({
    kind: TRAY_KIND,
    ...data,
});

/** Whether a thread's data is the tray's: its kind. The rest is checked when it runs. */
export function isTrayWorker(data: unknown): boolean {
    return typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === TRAY_KIND;
}

const HEARTBEAT_MS = 500;

/** The window class: one per process, as one tray runs at a time. */
export const TRAY_CLASS = 'GameSlateTray';

/** What the tray's thread posts to the daemon's, checked there (it crosses threads). */
export const TrayMessageSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('ready'), hwnd: z.string().regex(/^\d+$/), iconShown: z.boolean() }),
    z.object({ type: z.literal('command'), command: z.enum(TRAY_COMMANDS) }),
    z.object({ type: z.literal('log'), line: z.string() }),
]);
export type TrayMessage = z.infer<typeof TrayMessageSchema>;

function post(message: TrayMessage): void {
    guard(parentPort, 'the tray runs in a worker thread');
    parentPort.postMessage(message);
}

/** Makes the window and icon, then runs the message loop until the window is closed. */
export function runTrayWorker(raw: unknown): void {
    const data = TrayWorkerDataSchema.parse(raw);
    runTrayOn(bindTrayHost(loadKoffi(data.koffiPath, 'shows its tray icon'), WM_TRAY), data, post);
}

/** The tray on `host`'s calls, posting to the daemon's thread with `send`. */
export function runTrayOn(
    host: TrayHost,
    data: TrayWorkerData,
    send: (message: TrayMessage) => void,
): void {
    /* Explorer gives a click's point in physical pixels; a thread that isn't per-monitor DPI aware
     * takes it as scaled ones, so on a scaled screen its menu opened far off, clamped into the
     * screen's bottom-right corner (TRAY-03, measured on the laptop at 150%). Set before the
     * window is made: a window keeps the awareness of the thread that made it. */
    if (!host.makeDpiAware()) {
        send({
            type: 'log',
            line: `[tray] Windows didn't make the tray DPI aware (error ${host.api.lastError()}): on a scaled screen its menu may open away from the icon`,
        });
    }
    const icon = host.loadIcon(data.iconPath);
    if (icon === 0n) {
        throw new Error(
            `Windows couldn't load the tray icon ${data.iconPath} (error ${host.api.lastError()})`,
        );
    }
    try {
        runWindow(host, icon, data, send);
    } finally {
        host.destroyIcon(icon);
        host.release();
    }
}

function runWindow(
    host: TrayHost,
    icon: bigint,
    data: TrayWorkerData,
    post: (message: TrayMessage) => void,
): void {
    const log = (line: string) => post({ type: 'log', line });
    let tray: TrayWindow | null = null;
    /* a throw inside the window procedure would reach Windows as a silent 0: say it instead */
    const hwnd = host.createWindow(TRAY_CLASS, data.title, (_hwnd, message, wParam, lParam) => {
        try {
            return tray ? tray.handle(message, wParam, lParam) : null;
        } catch (e) {
            /* Recovered: a throwing message handler is logged and Windows gets null, so the
             * tray's window procedure never throws */
            log(`[tray] ${e instanceof Error ? e.message : String(e)}`);
            return null;
        }
    });
    /* Node can't end a thread waiting inside GetMessageW, so process.exit (a crash, a stop that
     * didn't close the window) would wait on it for ever: a timer brings the loop back to
     * JavaScript, where a termination takes effect, twice a second */
    host.startHeartbeat(hwnd, HEARTBEAT_MS);
    tray = new TrayWindow(host.api, {
        hwnd,
        icon,
        tip: data.tip,
        taskbarCreated: host.registerMessage('TaskbarCreated'),
        status: () => readStatus(data.status),
        onCommand: command => post({ type: 'command', command }),
        log,
    });
    const iconShown = tray.showIcon();
    post({ type: 'ready', hwnd: hwnd.toString(), iconShown });
    host.runMessageLoop();
}
