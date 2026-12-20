import type { KoffiModule } from '@gameslate/sources';
import type { MenuEntry, TrayApi } from './tray-window.js';
import { guard } from '@gameslate/sdk';

/*
 * user32's and shell32's calls for the tray icon, bound through koffi (docs/specs/windows-tray.md).
 * koffi's native file is the one the emulator reader loads (beside the bundle, WINMEM-09). Every
 * value koffi hands back is made a plain type here, so tray-window.ts works with bigints and
 * numbers. Windows only: the live test (tray-user32.test.ts) runs it on CI's Windows job.
 */

/** A window procedure: the answer, or null to leave the message to DefWindowProcW. */
export type WindowProc = (
    hwnd: bigint,
    message: number,
    wParam: bigint,
    lParam: bigint,
) => bigint | null;

/** What the tray's thread needs beyond TrayApi: its window, icon and message loop. */
export interface TrayHost {
    api: TrayApi;
    /** Registers the class and makes a hidden window of it: never shown, off the taskbar */
    createWindow(className: string, title: string, proc: WindowProc): bigint;
    /** The .ico at `file`, at the tray's small-icon size, or 0n when Windows can't load it */
    loadIcon(file: string): bigint;
    destroyIcon(icon: bigint): void;
    registerMessage(name: string): number;
    /** GetMessageW until WM_QUIT; throws when GetMessageW fails */
    runMessageLoop(): void;
    /** SetThreadDpiAwarenessContext(PER_MONITOR_AWARE_V2) for the calling thread: false when
     * Windows refused it (or has no such call: before Windows 10 1703) */
    makeDpiAware(): boolean;
    /** A WM_TIMER to `hwnd` every `ms`: the thread's loop comes back to JavaScript that often */
    startHeartbeat(hwnd: bigint, ms: number): void;
    /** Unregisters the class and the window procedure, once the window is gone */
    release(): void;
}

/** koffi gives a pointer-sized integer as a number when it fits, else a bigint */
export function bigOf(value: unknown, what: string): bigint {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
    if (value === null) return 0n;
    throw new Error(`koffi gave ${what} as ${typeof value}, not an integer`);
}

export function numberOf(value: unknown, what: string): number {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
    if (
        typeof value === 'bigint' &&
        value <= BigInt(Number.MAX_SAFE_INTEGER) &&
        value >= BigInt(Number.MIN_SAFE_INTEGER)
    ) {
        return Number(value);
    }
    throw new Error(`koffi gave ${what} as ${typeof value}, not an integer`);
}

/* x64 sizes, so a declaration koffi lays out differently fails at load, not as garbage calls */
const WNDCLASSEXW_BYTES = 80;
const NOTIFYICONDATAW_BYTES = 976;
const MSG_BYTES = 48;

const NIM_ADD = 0;
const NIM_DELETE = 2;
const NIM_SETVERSION = 4;
const NIF_MESSAGE = 0x1;
const NIF_ICON = 0x2;
const NIF_TIP = 0x4;
const NIF_SHOWTIP = 0x80;
const NOTIFYICON_VERSION_4 = 4;
/* GameSlate has one icon on its window */
const ICON_ID = 1;
const MF_STRING = 0x0;
const MF_GRAYED = 0x1;
const MF_SEPARATOR = 0x800;
const TPM_RIGHTBUTTON = 0x2;
const TPM_BOTTOMALIGN = 0x20;
const TPM_NONOTIFY = 0x80;
const TPM_RETURNCMD = 0x100;
/* Reset pairing's boxes: MB_ICONWARNING, and MB_SETFOREGROUND with MB_TOPMOST, as a tray program
 * isn't the foreground one; its question adds MB_YESNO and MB_DEFBUTTON2 (No), its failure is MB_OK */
export const MB_OK_WARNING = 0x30 | 0x10000 | 0x40000;
export const MB_YES_NO_QUESTION = MB_OK_WARNING | 0x4 | 0x100;
const WS_POPUP = 0x8000_0000;
const WS_EX_TOOLWINDOW = 0x80;
const IMAGE_ICON = 1;
const LR_LOADFROMFILE = 0x10;
const SM_CXSMICON = 49;
const SM_CYSMICON = 50;
const HEARTBEAT_TIMER = 1;
/* DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, (DPI_AWARENESS_CONTEXT)-4 */
const DPI_PER_MONITOR_V2 = -4;

/* koffi names types once per loaded module: a second tray in one thread (the live test) reuses them */
const declared = new WeakMap<KoffiModule, ReturnType<typeof declareNewTypes>>();

function declareTypes(koffi: KoffiModule) {
    const known = declared.get(koffi);
    if (known) return known;
    const proto = declareNewTypes(koffi);
    declared.set(koffi, proto);
    return proto;
}

function declareNewTypes(koffi: KoffiModule) {
    const wndClass = koffi.struct('GS_WNDCLASSEXW', {
        cbSize: 'uint32_t',
        style: 'uint32_t',
        lpfnWndProc: 'uintptr_t',
        cbClsExtra: 'int32_t',
        cbWndExtra: 'int32_t',
        hInstance: 'uintptr_t',
        hIcon: 'uintptr_t',
        hCursor: 'uintptr_t',
        hbrBackground: 'uintptr_t',
        lpszMenuName: 'uintptr_t',
        lpszClassName: 'const char16_t *',
        hIconSm: 'uintptr_t',
    });
    const notifyIcon = koffi.struct('GS_NOTIFYICONDATAW', {
        cbSize: 'uint32_t',
        hWnd: 'uintptr_t',
        uID: 'uint32_t',
        uFlags: 'uint32_t',
        uCallbackMessage: 'uint32_t',
        hIcon: 'uintptr_t',
        szTip: koffi.array('char16_t', 128, 'String'),
        dwState: 'uint32_t',
        dwStateMask: 'uint32_t',
        szInfo: koffi.array('char16_t', 256, 'String'),
        uVersion: 'uint32_t',
        szInfoTitle: koffi.array('char16_t', 64, 'String'),
        dwInfoFlags: 'uint32_t',
        guidItem: koffi.array('uint32_t', 4),
        hBalloonIcon: 'uintptr_t',
    });
    const msg = koffi.struct('GS_MSG', {
        hwnd: 'uintptr_t',
        message: 'uint32_t',
        wParam: 'uintptr_t',
        lParam: 'intptr_t',
        time: 'uint32_t',
        ptX: 'int32_t',
        ptY: 'int32_t',
        lPrivate: 'uint32_t',
    });
    guard(
        koffi.sizeof(wndClass) === WNDCLASSEXW_BYTES &&
            koffi.sizeof(notifyIcon) === NOTIFYICONDATAW_BYTES &&
            koffi.sizeof(msg) === MSG_BYTES,
        "koffi laid out the tray's structures at sizes x64 Windows doesn't use",
    );
    return koffi.proto(
        'intptr_t __stdcall GS_WNDPROC(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
    );
}

/* The calls, by their C declarations. */
function declareCalls(koffi: KoffiModule) {
    const user32 = koffi.load('user32.dll');
    const shell32 = koffi.load('shell32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    return {
        moduleHandle: kernel32.func('uintptr_t __stdcall GetModuleHandleW(const char16_t *name)'),
        lastError: kernel32.func('uint32_t __stdcall GetLastError()'),
        registerClass: user32.func('uint16_t __stdcall RegisterClassExW(const GS_WNDCLASSEXW *c)'),
        unregisterClass: user32.func(
            'int __stdcall UnregisterClassW(const char16_t *name, uintptr_t instance)',
        ),
        createWindow: user32.func(
            'uintptr_t __stdcall CreateWindowExW(uint32_t ex, const char16_t *cls, const char16_t *title, uint32_t style, int x, int y, int w, int h, uintptr_t parent, uintptr_t menu, uintptr_t instance, uintptr_t param)',
        ),
        defWindowProc: user32.func(
            'intptr_t __stdcall DefWindowProcW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
        ),
        destroyWindow: user32.func('int __stdcall DestroyWindow(uintptr_t hwnd)'),
        getMessage: user32.func(
            'int __stdcall GetMessageW(_Out_ GS_MSG *msg, uintptr_t hwnd, uint32_t min, uint32_t max)',
        ),
        translateMessage: user32.func('int __stdcall TranslateMessage(const GS_MSG *msg)'),
        dispatchMessage: user32.func('intptr_t __stdcall DispatchMessageW(const GS_MSG *msg)'),
        postMessage: user32.func(
            'int __stdcall PostMessageW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
        ),
        postQuitMessage: user32.func('void __stdcall PostQuitMessage(int code)'),
        registerMessage: user32.func(
            'uint32_t __stdcall RegisterWindowMessageW(const char16_t *name)',
        ),
        loadImage: user32.func(
            'uintptr_t __stdcall LoadImageW(uintptr_t instance, const char16_t *name, uint32_t type, int cx, int cy, uint32_t flags)',
        ),
        destroyIcon: user32.func('int __stdcall DestroyIcon(uintptr_t icon)'),
        systemMetric: user32.func('int __stdcall GetSystemMetrics(int index)'),
        setTimer: user32.func(
            'uintptr_t __stdcall SetTimer(uintptr_t hwnd, uintptr_t id, uint32_t ms, uintptr_t proc)',
        ),
        createPopupMenu: user32.func('uintptr_t __stdcall CreatePopupMenu()'),
        appendMenu: user32.func(
            'int __stdcall AppendMenuW(uintptr_t menu, uint32_t flags, uintptr_t id, const char16_t *label)',
        ),
        setDefaultItem: user32.func(
            'int __stdcall SetMenuDefaultItem(uintptr_t menu, uint32_t id, uint32_t byPosition)',
        ),
        setForegroundWindow: user32.func('int __stdcall SetForegroundWindow(uintptr_t hwnd)'),
        trackPopupMenu: user32.func(
            'int __stdcall TrackPopupMenu(uintptr_t menu, uint32_t flags, int x, int y, int reserved, uintptr_t hwnd, uintptr_t rect)',
        ),
        destroyMenu: user32.func('int __stdcall DestroyMenu(uintptr_t menu)'),
        messageBox: user32.func(
            'int __stdcall MessageBoxW(uintptr_t hwnd, const char16_t *text, const char16_t *caption, uint32_t type)',
        ),
        notifyIcon: shell32.func(
            'int __stdcall Shell_NotifyIconW(uint32_t message, GS_NOTIFYICONDATAW *data)',
        ),
    };
}

type Calls = ReturnType<typeof declareCalls>;

const notifyData = (hwnd: bigint, fields: Record<string, unknown> = {}) => ({
    cbSize: NOTIFYICONDATAW_BYTES,
    hWnd: hwnd,
    uID: ICON_ID,
    uFlags: 0,
    uCallbackMessage: 0,
    hIcon: 0n,
    szTip: '',
    dwState: 0,
    dwStateMask: 0,
    szInfo: '',
    uVersion: 0,
    szInfoTitle: '',
    dwInfoFlags: 0,
    guidItem: [0, 0, 0, 0],
    hBalloonIcon: 0n,
    ...fields,
});

function trayApi(fn: Calls, trayMessage: number): TrayApi {
    const ok = (value: unknown) => value !== 0 && value !== false && value !== null;
    return {
        addIcon(hwnd, icon, tip) {
            const data = notifyData(hwnd, {
                uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP,
                uCallbackMessage: trayMessage,
                hIcon: icon,
                szTip: tip,
                uVersion: NOTIFYICON_VERSION_4,
            });
            return ok(fn.notifyIcon(NIM_ADD, data));
        },
        setVersion: hwnd =>
            ok(fn.notifyIcon(NIM_SETVERSION, notifyData(hwnd, { uVersion: NOTIFYICON_VERSION_4 }))),
        removeIcon: hwnd => ok(fn.notifyIcon(NIM_DELETE, notifyData(hwnd))),
        createPopupMenu: () => bigOf(fn.createPopupMenu(), 'a menu handle'),
        appendMenu: (menu, item: MenuEntry) =>
            item.kind === 'separator'
                ? ok(fn.appendMenu(menu, MF_SEPARATOR, 0, null))
                : ok(
                      fn.appendMenu(
                          menu,
                          MF_STRING | (item.enabled ? 0 : MF_GRAYED),
                          item.id,
                          item.label,
                      ),
                  ),
        setDefaultItem: (menu, id) => ok(fn.setDefaultItem(menu, id, 0)),
        setForegroundWindow: hwnd => ok(fn.setForegroundWindow(hwnd)),
        trackPopupMenu: (menu, x, y, hwnd) =>
            numberOf(
                fn.trackPopupMenu(
                    menu,
                    TPM_RIGHTBUTTON | TPM_BOTTOMALIGN | TPM_NONOTIFY | TPM_RETURNCMD,
                    x,
                    y,
                    0,
                    hwnd,
                    0,
                ),
                'a menu choice',
            ),
        destroyMenu: menu => ok(fn.destroyMenu(menu)),
        postMessage: (hwnd, message, wParam, lParam) =>
            ok(fn.postMessage(hwnd, message, wParam, lParam)),
        destroyWindow: hwnd => ok(fn.destroyWindow(hwnd)),
        postQuitMessage: code => void fn.postQuitMessage(code),
        askYesNo: (hwnd, text, caption) =>
            numberOf(fn.messageBox(hwnd, text, caption, MB_YES_NO_QUESTION), 'a button id'),
        warn: (h, text, title) => numberOf(fn.messageBox(h, text, title, MB_OK_WARNING), 'an id'),
        lastError: () => numberOf(fn.lastError(), 'an error code'),
    };
}

/* what every call of the binding shares */
interface Binding {
    koffi: KoffiModule;
    fn: Calls;
    wndProc: ReturnType<typeof declareTypes>;
    instance: bigint;
}

/* Registers the window class with `proc` as its procedure: koffi's callback, to unregister later. */
function registerClass(
    { koffi, fn, wndProc, instance }: Binding,
    className: string,
    proc: WindowProc,
): bigint {
    const callback = koffi.register(
        (hwnd: unknown, message: unknown, wParam: unknown, lParam: unknown) => {
            const h = bigOf(hwnd, 'a window handle');
            const m = numberOf(message, 'a message');
            const w = bigOf(wParam, 'a wParam');
            const l = bigOf(lParam, 'an lParam');
            return proc(h, m, w, l) ?? bigOf(fn.defWindowProc(h, m, w, l), 'an answer');
        },
        koffi.pointer(wndProc),
    );
    const atom: unknown = fn.registerClass({
        cbSize: WNDCLASSEXW_BYTES,
        style: 0,
        lpfnWndProc: callback,
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: instance,
        hIcon: 0,
        hCursor: 0,
        hbrBackground: 0,
        lpszMenuName: 0,
        lpszClassName: className,
        hIconSm: 0,
    });
    if (!atom) {
        koffi.unregister(callback);
        throw new Error(
            `Windows refused the tray's window class (error ${numberOf(fn.lastError(), 'an error code')})`,
        );
    }
    return callback;
}

/* GetMessageW until WM_QUIT (0); -1 is a failure */
function runMessageLoop(fn: Calls): void {
    const msg = {};
    for (;;) {
        const got = numberOf(fn.getMessage(msg, 0, 0, 0), 'a GetMessageW result');
        if (got === 0) return;
        if (got === -1) {
            throw new Error(
                `the tray's message loop failed (error ${numberOf(fn.lastError(), 'an error code')})`,
            );
        }
        fn.translateMessage(msg);
        fn.dispatchMessage(msg);
    }
}

/** The tray's calls through koffi, for the thread that owns its window. `trayMessage` is the
 * message the icon sends its window (WM_TRAY). */
export function bindTrayHost(koffi: KoffiModule, trayMessage: number): TrayHost {
    const wndProc = declareTypes(koffi);
    const fn = declareCalls(koffi);
    const instance = bigOf(fn.moduleHandle(null), 'a module handle');
    let registered: { className: string; callback: bigint } | null = null;
    return {
        api: trayApi(fn, trayMessage),
        createWindow(className, title, proc) {
            const callback = registerClass({ koffi, fn, wndProc, instance }, className, proc);
            registered = { className, callback };
            const hwnd = bigOf(
                fn.createWindow(
                    WS_EX_TOOLWINDOW,
                    className,
                    title,
                    WS_POPUP,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    instance,
                    0,
                ),
                'a window handle',
            );
            if (hwnd === 0n) {
                throw new Error(
                    `Windows made no window for the tray (error ${numberOf(fn.lastError(), 'an error code')})`,
                );
            }
            return hwnd;
        },
        loadIcon: file =>
            bigOf(
                fn.loadImage(
                    0,
                    file,
                    IMAGE_ICON,
                    fn.systemMetric(SM_CXSMICON),
                    fn.systemMetric(SM_CYSMICON),
                    LR_LOADFROMFILE,
                ),
                'an icon handle',
            ),
        destroyIcon: icon => void fn.destroyIcon(icon),
        registerMessage: name => numberOf(fn.registerMessage(name), 'a message id'),
        runMessageLoop: () => runMessageLoop(fn),
        makeDpiAware() {
            /* looked up here, not with the other calls: an older Windows without it keeps a tray */
            let set: (context: number) => unknown;
            try {
                set = koffi
                    .load('user32.dll')
                    .func('intptr_t __stdcall SetThreadDpiAwarenessContext(intptr_t context)');
            } catch {
                /* Recovered: an older Windows without the call stays unaware of DPI, so false
                 * and the tray still works */
                return false;
            }
            return bigOf(set(DPI_PER_MONITOR_V2), 'an awareness context') !== 0n;
        },
        startHeartbeat(hwnd, ms) {
            if (bigOf(fn.setTimer(hwnd, HEARTBEAT_TIMER, ms, 0), 'a timer id') === 0n) {
                throw new Error(
                    `Windows gave the tray no timer (error ${numberOf(fn.lastError(), 'an error code')})`,
                );
            }
        },
        release() {
            if (!registered) return;
            fn.unregisterClass(registered.className, instance);
            koffi.unregister(registered.callback);
            registered = null;
        },
    };
}

/** PostMessageW alone, for the daemon's thread to reach the tray's window. */
export function bindPostMessage(
    koffi: KoffiModule,
): (hwnd: bigint, message: number, wParam: bigint, lParam: bigint) => boolean {
    const post = koffi
        .load('user32.dll')
        .func(
            'int __stdcall PostMessageW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
        );
    return (hwnd, message, wParam, lParam) =>
        numberOf(post(hwnd, message, wParam, lParam), 'a PostMessageW result') !== 0;
}
