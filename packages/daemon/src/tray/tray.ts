import { Worker } from 'node:worker_threads';
import { newStatusBuffer, REFUSALS_TOLD, writeStatus, type TrayCommands } from './menu.js';
import { WM_CLOSE, WM_NOT_RESTARTED, WM_PAIRING_NOT_RESET } from './window.js';
import { TrayMessageSchema, trayWorkerData, type TrayWorkerData } from './worker.js';
import { PRODUCT_NAME } from '../brand.js';

/*
 * The daemon's side of the Windows tray icon (docs/specs/windows-tray.md): starts the tray's
 * thread, keeps its status line current, runs the commands it posts, and closes it on shutdown.
 * A tray that can't be made is logged and Mabel runs on (TRAY-09).
 */

/* how often the status line is refreshed: a menu opened just after a game starts may lag by this */
const STATUS_REFRESH_MS = 1000;
/** The status line when it can't be worked out. */
export const STATUS_UNKNOWN = `Status unknown (${PRODUCT_NAME}'s log says why)`;
/* how long the tray's thread has to take its icon down before it's terminated */
const CLOSE_WAIT_MS = 3000;

/** The parts of a Worker the tray uses, so tests can give a fake. */
export interface TrayThread {
    on(event: 'message', listener: (message: unknown) => void): unknown;
    on(event: 'error', listener: (error: Error) => void): unknown;
    on(event: 'exit', listener: (code: number) => void): unknown;
    terminate(): Promise<number>;
}

export interface TrayOptions {
    /** the bundle, which runs the tray's thread too (cli.ts dispatches on its workerData) */
    entryFile: string;
    koffiPath: string;
    iconPath: string;
    port: number;
    /** the status line now */
    status: () => string;
    commands: TrayCommands;
    /** PostMessageW from the daemon's thread, bound on first use (it loads koffi) */
    postMessage: () => (hwnd: bigint, message: number, wParam: bigint, lParam: bigint) => boolean;
    log: (line: string) => void;
    startThread?: (entryFile: string, data: TrayWorkerData) => TrayThread;
}

export interface Tray {
    /** Takes the icon down and ends the tray's thread. */
    stop(): Promise<void>;
}

/** The hidden window's title: the port tells two Mabels' windows apart (a check finds it). */
export const trayWindowTitle = (port: number) => `${PRODUCT_NAME} on port ${port}`;

const newWorker = (entryFile: string, data: TrayWorkerData): TrayThread =>
    new Worker(entryFile, { workerData: data });

/* what the tray's window says in a box of its own: a Factory reset the player said Yes to that
 * failed (TRAY-13), or a Restart that was refused (STEAMENTRY-30), by its number. The reason is in
 * the log already */
function tell(o: TrayOptions, hwnd: bigint | null, what: string, message: [number, bigint]): void {
    try {
        if (hwnd === null) {
            o.log(`[tray] the tray's window isn't up: it can't say ${what}`);
            return;
        }
        if (o.postMessage()(hwnd, ...message, 0n)) return;
        o.log(`[tray] Windows didn't pass the tray's window that ${what}`);
    } catch (e) {
        /* Recovered: if the tray cannot be told, it is logged; there is nothing else to notify */
        o.log(`[tray] ${e instanceof Error ? e.message : String(e)}: the tray can't say ${what}`);
    }
}

/** Starts the tray's thread. Never throws: a tray that fails is logged (TRAY-09). */
export function startTray(o: TrayOptions): Tray {
    const status = newStatusBuffer();
    /* the line can't be worked out (a game no loaded plugin lists): the menu says so, never an
     * old line as if it were current, and the log says why, once */
    let failed: string | null = null;
    const refresh = () => {
        try {
            writeStatus(status, o.status());
            failed = null;
        } catch (e) {
            /* Recovered: a failed status read is written as the unknown status and logged once
             * per distinct message */
            const message = e instanceof Error ? e.message : String(e);
            writeStatus(status, STATUS_UNKNOWN);
            if (message !== failed) o.log(`[tray] no status line: ${message}`);
            failed = message;
        }
    };
    refresh();
    const timer = setInterval(refresh, STATUS_REFRESH_MS);
    timer.unref();
    let hwnd: bigint | null = null;
    let exited = false;
    const thread = (o.startThread ?? newWorker)(
        o.entryFile,
        trayWorkerData({
            koffiPath: o.koffiPath,
            iconPath: o.iconPath,
            title: trayWindowTitle(o.port),
            tip: PRODUCT_NAME,
            status,
        }),
    );
    const exit = new Promise<void>(resolve => {
        thread.on('exit', () => {
            exited = true;
            resolve();
        });
    });
    thread.on('message', raw => {
        const parsed = TrayMessageSchema.safeParse(raw);
        if (!parsed.success) {
            o.log(`[tray] the tray's thread sent ${JSON.stringify(raw)}: ${parsed.error.message}`);
            return;
        }
        const m = parsed.data;
        if (m.type === 'log') o.log(m.line);
        else if (m.type === 'ready') {
            hwnd = BigInt(m.hwnd);
            if (m.iconShown) o.log(`[tray] ${PRODUCT_NAME} is in the tray`);
        } else {
            const outcome = o.commands.run(m.command, why =>
                tell(o, hwnd, 'Restart was refused', [
                    WM_NOT_RESTARTED,
                    BigInt(REFUSALS_TOLD.indexOf(why)),
                ]),
            );
            if (outcome === 'reset-failed')
                tell(o, hwnd, 'Factory reset failed', [WM_PAIRING_NOT_RESET, 0n]);
        }
    });
    thread.on('error', e =>
        o.log(
            `[tray] ${PRODUCT_NAME} has no tray icon: ${e.message}. It runs on; open it at http://localhost:${o.port}`,
        ),
    );
    /* a PostMessageW that can't be bound or refuses leaves terminate, said in the log */
    const postClose = (window: bigint): boolean => {
        try {
            if (o.postMessage()(window, WM_CLOSE, 0n, 0n)) return true;
            o.log("[tray] Windows didn't pass the close to the tray's window: ended its thread");
        } catch (e) {
            /* Recovered: a failed close is logged and the caller is told the window did not
             * close (false), so it ends the thread */
            o.log(`[tray] ${e instanceof Error ? e.message : String(e)}: ended its thread`);
        }
        return false;
    };
    return {
        async stop() {
            clearInterval(timer);
            if (exited) return;
            if (hwnd !== null && postClose(hwnd)) {
                const waited = await Promise.race([
                    exit.then(() => true),
                    new Promise<boolean>(r => setTimeout(() => r(false), CLOSE_WAIT_MS).unref()),
                ]);
                if (waited) return;
                o.log("[tray] the tray's thread didn't close: ended it");
            }
            await thread.terminate();
        },
    };
}
