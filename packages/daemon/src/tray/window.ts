import {
    commandOfMenuId,
    MENU_IDS,
    FACTORY_RESET_FAILED,
    FACTORY_RESET_QUESTION,
    restartRefusedBox,
    trayMenu,
    type TrayCommand,
} from './menu.js';
import { PRODUCT_NAME } from '../brand.js';

/*
 * The tray icon's hidden window (docs/specs/windows-tray.md): what it does with each message
 * Windows sends it. The user32 and shell32 calls come in as parameters (TrayApi), bound through
 * koffi in tray-user32.ts, so everything here is tested on Linux with fakes, as windows-memory.ts
 * is with kernel32.
 */

/** The user32 and shell32 calls the tray makes. Handles are bigints. */
export interface TrayApi {
    /** Shell_NotifyIconW(NIM_ADD): false when Windows refused it */
    addIcon(hwnd: bigint, icon: bigint, tip: string): boolean;
    /** Shell_NotifyIconW(NIM_SETVERSION, 4): clicks then come as NIN_SELECT and WM_CONTEXTMENU */
    setVersion(hwnd: bigint): boolean;
    /** Shell_NotifyIconW(NIM_DELETE) */
    removeIcon(hwnd: bigint): boolean;
    createPopupMenu(): bigint;
    /** AppendMenuW: MF_STRING (with MF_GRAYED for a line that can't be clicked) or MF_SEPARATOR */
    appendMenu(menu: bigint, item: MenuEntry): boolean;
    /** SetMenuDefaultItem by id */
    setDefaultItem(menu: bigint, id: number): boolean;
    setForegroundWindow(hwnd: bigint): boolean;
    /** TrackPopupMenu with TPM_RETURNCMD: the id chosen, 0 for none */
    trackPopupMenu(menu: bigint, x: number, y: number, hwnd: bigint): number;
    destroyMenu(menu: bigint): boolean;
    postMessage(hwnd: bigint, message: number, wParam: bigint, lParam: bigint): boolean;
    destroyWindow(hwnd: bigint): boolean;
    postQuitMessage(code: number): void;
    /** MessageBoxW with Yes and No, No the default, owned by `hwnd`: the button pressed (IDYES,
     * IDNO), 0 when Windows showed none */
    askYesNo(hwnd: bigint, text: string, caption: string): number;
    /** MessageBoxW with OK and a warning sign, owned by `hwnd`: 0 when Windows showed none */
    warn(hwnd: bigint, text: string, caption: string): number;
    lastError(): number;
}

export const IDYES = 6;

export type MenuEntry =
    { kind: 'text'; id: number; label: string; enabled: boolean } | { kind: 'separator' };

export const WM_NULL = 0x0000;
export const WM_DESTROY = 0x0002;
export const WM_CLOSE = 0x0010;
export const WM_CONTEXTMENU = 0x007b;
export const WM_COMMAND = 0x0111;
const WM_USER = 0x0400;
const WM_APP = 0x8000;
/** The icon's own messages to the window (uCallbackMessage). */
export const WM_TRAY = WM_APP + 1;
/** The daemon's thread to the window: a Factory reset the player said Yes to failed (TRAY-13). */
export const WM_PAIRING_NOT_RESET = WM_APP + 2;
/** The same for a Restart that was refused (STEAMENTRY-30): wParam is its place in REFUSALS_TOLD. */
export const WM_NOT_RESTARTED = WM_APP + 3;
/* NOTIFYICON_VERSION_4's events, in the low word of lParam */
export const NIN_SELECT = WM_USER;
export const NIN_KEYSELECT = WM_USER + 1;

/* NOTIFYICON_VERSION_4 puts the click's screen position in wParam: x low, y high, each signed */
const signed16 = (v: bigint): number => {
    const n = Number(v & 0xffffn);
    return n >= 0x8000 ? n - 0x10000 : n;
};

export interface TrayWindowOptions {
    hwnd: bigint;
    icon: bigint;
    tip: string;
    /** TaskbarCreated's message id: Explorer sends it when the taskbar (re)starts */
    taskbarCreated: number;
    /** the status line, read when the menu opens */
    status: () => string;
    onCommand: (command: TrayCommand) => void;
    log: (line: string) => void;
}

/** The hidden window's behaviour. `handle` answers a message, or null for DefWindowProcW. */
export class TrayWindow {
    private shown = false;
    /* Factory reset's message box is open: its modal loop still runs this window's messages */
    private asking = false;
    /* WM_CLOSE came (a Quit or Restart): it destroys an open question, which then answers 0 */
    private closing = false;
    /* the message that Factory reset failed is open: a second failure meanwhile adds no box */
    private warning = false;

    constructor(
        private readonly api: TrayApi,
        private readonly o: TrayWindowOptions,
    ) {}

    /** Whether the icon is in the tray now. */
    get iconShown(): boolean {
        return this.shown;
    }

    /** Puts the icon in the tray; a refusal is logged, and Explorer's next TaskbarCreated tries again. */
    showIcon(): boolean {
        this.shown = this.api.addIcon(this.o.hwnd, this.o.icon, this.o.tip);
        /* in the tray but on the old protocol: its clicks wouldn't be read, so say so */
        if (this.shown && !this.api.setVersion(this.o.hwnd)) {
            this.failed("didn't take the tray icon's version 4: its clicks won't be read");
        }
        if (!this.shown) {
            this.o.log(
                `[tray] Windows didn't put ${PRODUCT_NAME}'s icon in the tray (error ${this.api.lastError()}); ${PRODUCT_NAME} runs on, and tries again when the taskbar restarts`,
            );
        }
        return this.shown;
    }

    handle(message: number, wParam: bigint, lParam: bigint): bigint | null {
        if (message === this.o.taskbarCreated) {
            this.showIcon();
            return 0n;
        }
        switch (message) {
            case WM_TRAY:
                this.iconEvent(Number(lParam & 0xffffn), wParam);
                return 0n;
            case WM_COMMAND: {
                const command = commandOfMenuId(Number(wParam & 0xffffn));
                if (command) this.choose(command);
                return 0n;
            }
            case WM_PAIRING_NOT_RESET:
                this.warn(FACTORY_RESET_FAILED, 'Factory reset failed');
                return 0n;
            case WM_NOT_RESTARTED: {
                const box = restartRefusedBox(Number(wParam));
                if (box) this.warn(box, 'Restart was refused');
                return 0n;
            }
            case WM_CLOSE:
                this.closing = true;
                if (this.shown && !this.api.removeIcon(this.o.hwnd)) {
                    this.failed(`didn't take ${PRODUCT_NAME}'s icon out of the tray`);
                }
                this.shown = false;
                if (!this.api.destroyWindow(this.o.hwnd))
                    this.failed("didn't close the tray's window");
                return 0n;
            case WM_DESTROY:
                this.api.postQuitMessage(0);
                return 0n;
            default:
                return null;
        }
    }

    /* the core's words only: the message carries at most a number, so another program posting it can
     * show only these boxes */
    private warn(box: { text: string; caption: string }, what: string): void {
        if (this.warning) {
            this.o.log(`[tray] ${what} again, or as another message was open`);
            return;
        }
        this.warning = true;
        let shown: number;
        try {
            shown = this.api.warn(this.o.hwnd, box.text, box.caption);
        } finally {
            this.warning = false;
        }
        if (shown === 0 && this.closing) {
            this.o.log(`[tray] ${what}: ${PRODUCT_NAME} stopped before its message was closed`);
        } else if (shown === 0) this.failed(`showed no message that ${what}`);
    }

    private failed(what: string): void {
        this.o.log(`[tray] Windows ${what} (error ${this.api.lastError()})`);
    }

    private iconEvent(event: number, anchor: bigint): void {
        if (event === NIN_SELECT || event === NIN_KEYSELECT) this.o.onCommand('open');
        else if (event === WM_CONTEXTMENU) this.showMenu(signed16(anchor), signed16(anchor >> 16n));
    }

    /* SetForegroundWindow first, or the menu stays open after a click outside it; WM_NULL after,
     * so a second right-click opens it again (TrackPopupMenu's documented remarks) */
    private showMenu(x: number, y: number): void {
        const menu = this.api.createPopupMenu();
        if (menu === 0n) {
            this.o.log(`[tray] Windows made no menu (error ${this.api.lastError()})`);
            return;
        }
        try {
            for (const item of trayMenu(this.o.status())) {
                if (!this.api.appendMenu(menu, menuEntryOf(item))) {
                    this.failed(`left "${'label' in item ? item.label : '---'}" out of the menu`);
                }
                if (item.kind === 'command' && item.isDefault) {
                    if (!this.api.setDefaultItem(menu, MENU_IDS[item.command])) {
                        this.failed(`didn't make "${item.label}" the menu's default`);
                    }
                }
            }
            this.api.setForegroundWindow(this.o.hwnd);
            const chosen = this.api.trackPopupMenu(menu, x, y, this.o.hwnd);
            this.api.postMessage(this.o.hwnd, WM_NULL, 0n, 0n);
            const command = commandOfMenuId(chosen);
            if (command) this.choose(command);
        } finally {
            this.api.destroyMenu(menu);
        }
    }

    /* Factory reset acts only on the player's Yes (PAIRING-18, TRAY-13), however it was asked
     * for: the menu, or a WM_COMMAND another program posted */
    private choose(command: TrayCommand): void {
        if (command !== 'factory-reset') return this.o.onCommand(command);
        if (this.asking) {
            this.o.log('[tray] Factory reset: its question is open already');
            return;
        }
        this.asking = true;
        let answer: number;
        try {
            const { text, caption } = FACTORY_RESET_QUESTION;
            answer = this.api.askYesNo(this.o.hwnd, text, caption);
        } finally {
            this.asking = false;
        }
        if (answer === 0 && this.closing) {
            this.o.log(
                `[tray] Factory reset: ${PRODUCT_NAME} stopped before it was answered; nothing was reset`,
            );
        } else if (answer === 0) {
            this.failed('showed no question for Factory reset: nothing was reset');
        } else if (answer === IDYES) this.o.onCommand(command);
    }
}

/* The status line has no id, so it can't be chosen even if Windows let it be clicked. */
function menuEntryOf(item: ReturnType<typeof trayMenu>[number]): MenuEntry {
    switch (item.kind) {
        case 'status':
            return { kind: 'text', id: 0, label: item.label, enabled: false };
        case 'separator':
            return { kind: 'separator' };
        case 'command':
            return { kind: 'text', id: MENU_IDS[item.command], label: item.label, enabled: true };
    }
}
