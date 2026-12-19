/*
 * The user32 and shell32 calls tools/windows-tray-check.mjs makes, through koffi's native file:
 * finding GameSlate's tray window, reading its menu and where it opened, and the processes on a
 * port. Windows only.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const MN_GETHMENU = 0x01e1;
const BM_CLICK = 0x00f5;
const DM_GETDEFID = 0x0400;
const DC_HASDEFID = 0x534b;
const MF_BYPOSITION = 0x400;
const MF_GRAYED = 0x1;
const MF_SEPARATOR = 0x800;
const MF_DEFAULT = 0x1000;
export const ICON_ID = 1;
const SM_CXSCREEN = 0;
const SM_CYSCREEN = 1;
/* DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, (HANDLE)-4 */
const DPI_PER_MONITOR_V2 = -4;

/** The user32 calls the check makes, through koffi's native file at `koffiPath`. */
function declare(koffi) {
    const user32 = koffi.load('user32.dll');
    const shell32 = koffi.load('shell32.dll');
    koffi.struct('GS_RECT', {
        left: 'int32_t',
        top: 'int32_t',
        right: 'int32_t',
        bottom: 'int32_t',
    });
    koffi.struct('GS_NOTIFYICONIDENTIFIER', {
        cbSize: 'uint32_t',
        hWnd: 'uintptr_t',
        uID: 'uint32_t',
        guidItem: koffi.array('uint32_t', 4),
    });
    /* the check reads and posts screen positions as Explorer gives them: in physical pixels */
    user32.func('intptr_t __stdcall SetProcessDpiAwarenessContext(intptr_t ctx)')(
        DPI_PER_MONITOR_V2,
    );
    const fn = {
        iconRect: shell32.func(
            'int32_t __stdcall Shell_NotifyIconGetRect(const GS_NOTIFYICONIDENTIFIER *id, _Out_ GS_RECT *rect)',
        ),
        metric: user32.func('int __stdcall GetSystemMetrics(int index)'),
        windowRect: user32.func('int __stdcall GetWindowRect(uintptr_t hwnd, _Out_ GS_RECT *rect)'),
        find: user32.func(
            'uintptr_t __stdcall FindWindowExW(uintptr_t parent, uintptr_t after, const char16_t *cls, const char16_t *title)',
        ),
        threadOf: user32.func(
            'uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32_t *pid)',
        ),
        post: user32.func(
            'int __stdcall PostMessageW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
        ),
        send: user32.func(
            'intptr_t __stdcall SendMessageW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)',
        ),
        windowText: user32.func(
            'int __stdcall GetWindowTextW(uintptr_t hwnd, _Out_ uint8_t *buf, int max)',
        ),
        count: user32.func('int __stdcall GetMenuItemCount(uintptr_t menu)'),
        state: user32.func(
            'uint32_t __stdcall GetMenuState(uintptr_t menu, uint32_t id, uint32_t flags)',
        ),
        text: user32.func(
            'int __stdcall GetMenuStringW(uintptr_t menu, uint32_t id, _Out_ uint8_t *buf, int max, uint32_t flags)',
        ),
    };
    return fn;
}

/* the child windows of `parent` of class `cls`, in order */
function childrenOf(fn, parent, cls) {
    const found = [];
    for (let at = 0n; ;) {
        at = BigInt(fn.find(parent, at, cls, null) ?? 0);
        if (at === 0n) return found;
        found.push(at);
    }
}

/** The calls, through koffi's native file at `koffiPath`. */
export function bindUser32(koffiPath) {
    const fn = declare(createRequire(import.meta.url)(koffiPath));
    const big = v => (typeof v === 'bigint' ? v : BigInt(v ?? 0));
    const pidOf = hwnd => {
        const pid = [0];
        const thread = fn.threadOf(hwnd, pid);
        return { pid: Number(pid[0]), thread: Number(thread) };
    };
    const windowsOf = (thread, cls) => {
        const found = [];
        for (let at = 0n; ;) {
            at = big(fn.find(0, at, cls, null));
            if (at === 0n) return found;
            if (pidOf(at).thread === thread) found.push(at);
        }
    };
    return {
        /* where Explorer draws the icon, or null when it isn't in the tray (S_OK is 0) */
        iconRect(hwnd) {
            const rect = {};
            const id = { cbSize: 40, hWnd: hwnd, uID: ICON_ID, guidItem: [0, 0, 0, 0] };
            return fn.iconRect(id, rect) === 0 ? rect : null;
        },
        screenSize: () => ({ width: fn.metric(SM_CXSCREEN), height: fn.metric(SM_CYSCREEN) }),
        windowRect(hwnd) {
            const rect = {};
            return fn.windowRect(hwnd, rect) ? rect : null;
        },
        findWindow: (cls, title) => big(fn.find(0, 0, cls, title)),
        /* Clicks the taskbar's ^ button, which shows or hides the icons Windows keeps out of
         * sight (Windows 10 and Server 2022 put a new icon there); false when there's none
         * (Windows 11's taskbar, measured on Server 2025, draws it differently). */
        clickOverflowButton() {
            const taskbar = big(fn.find(0, 0, 'Shell_TrayWnd', null));
            const notify = taskbar === 0n ? 0n : big(fn.find(taskbar, 0, 'TrayNotifyWnd', null));
            const button = notify === 0n ? 0n : big(fn.find(notify, 0, 'Button', null));
            if (button === 0n) return false;
            fn.send(button, BM_CLICK, 0, 0);
            return true;
        },
        pidOf,
        post: (hwnd, msg, w, l) => fn.post(hwnd, msg, w, l) !== 0,
        /* the popup menus (#32768) open on `thread` */
        menusOf: thread => windowsOf(thread, '#32768'),
        /* the dialogs (#32770: a MessageBoxW) open on `thread` */
        dialogsOf: thread => windowsOf(thread, '#32770'),
        /* a dialog's default button: DM_GETDEFID's id, or null when it has none (DC_HASDEFID) */
        defaultButtonOf(dialog) {
            const got = Number(big(fn.send(dialog, DM_GETDEFID, 0, 0)));
            return got >>> 16 === DC_HASDEFID ? got & 0xffff : null;
        },
        /* a window's title, or a control's text */
        textOf(hwnd) {
            const buf = Buffer.alloc(2048);
            const chars = fn.windowText(hwnd, buf, 1024);
            return buf.subarray(0, chars * 2).toString('utf16le');
        },
        /* the texts of a dialog's controls of class `cls` (a message box's question is Static) */
        childTexts(parent, cls) {
            return childrenOf(fn, parent, cls).map(c => this.textOf(c));
        },
        /* a dialog's button clicked as a mouse click does (BM_CLICK), by its text; false when
         * it has none */
        clickButton(dialog, label) {
            const button = childrenOf(fn, dialog, 'Button').find(b => this.textOf(b) === label);
            if (button !== undefined) fn.send(button, BM_CLICK, 0, 0);
            return button !== undefined;
        },
        menuItems(menuWindow) {
            const menu = big(fn.send(menuWindow, MN_GETHMENU, 0, 0));
            if (menu === 0n) throw new Error('the menu window gave no menu');
            const items = [];
            for (let i = 0; i < fn.count(menu); i++) {
                const state = fn.state(menu, i, MF_BYPOSITION);
                const buf = Buffer.alloc(512);
                const chars = fn.text(menu, i, buf, 256, MF_BYPOSITION);
                items.push({
                    label: buf.subarray(0, chars * 2).toString('utf16le'),
                    separator: (state & MF_SEPARATOR) !== 0,
                    grayed: (state & MF_GRAYED) !== 0,
                    isDefault: (state & MF_DEFAULT) !== 0,
                });
            }
            return items;
        },
    };
}

/** The processes listening on TCP `port`, by Windows' own netstat. */
export function listenersOn(port) {
    const out = execFileSync(
        path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'NETSTAT.EXE'),
        ['-ano', '-p', 'TCP'],
        { encoding: 'utf8' },
    );
    return [
        ...new Set(
            out
                .split(/\r?\n/)
                .map(l => l.trim().split(/\s+/))
                .filter(c => c[0] === 'TCP' && c[3] === 'LISTENING' && c[1].endsWith(`:${port}`))
                .map(c => Number(c[4])),
        ),
    ];
}
