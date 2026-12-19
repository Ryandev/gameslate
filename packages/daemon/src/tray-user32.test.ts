import { describe, expect, it } from 'vitest';
import { loadKoffi } from '@gameslate/sources';
import { bigOf, bindTrayHost, MB_OK_WARNING, MB_YES_NO_QUESTION, numberOf } from './tray-user32.js';
import { MENU_IDS, type TrayCommand } from './tray-menu.js';
import { TrayWindow, WM_CLOSE, WM_COMMAND, WM_TRAY } from './tray-window.js';

/*
 * The tray's user32 calls through koffi (docs/specs/windows-tray.md). On Windows, with the
 * koffi.node named by GAMESLATE_KOFFI_NODE (CI's own build, then the zip's), a real hidden window
 * is made with the icon added, a menu command and then WM_CLOSE are posted to it, and its message
 * loop runs until the window is gone. The integer checks run everywhere.
 */

const KOFFI = process.env.GAMESLATE_KOFFI_NODE;
const LIVE = KOFFI !== undefined && KOFFI !== '';

describe("koffi's integers", () => {
    it('TRAY-09: a handle or count koffi gives is taken whole, or refused', () => {
        expect(bigOf(5, 'a handle')).toBe(5n);
        expect(bigOf(2n ** 63n, 'a handle')).toBe(2n ** 63n);
        expect(bigOf(null, 'a handle')).toBe(0n);
        expect(() => bigOf(2 ** 60, 'a handle')).toThrow('koffi gave a handle as number');
        expect(() => bigOf('5', 'a handle')).toThrow('koffi gave a handle as string');
        expect(numberOf(-1, 'a result')).toBe(-1);
        expect(numberOf(7n, 'a result')).toBe(7);
        expect(() => numberOf(2n ** 60n, 'a result')).toThrow('not an integer');
        expect(() => numberOf(-(2n ** 60n), 'a result')).toThrow('not an integer');
    });
});

describe("Reset pairing's message boxes", () => {
    /* MB_ICONWARNING 0x30, MB_SETFOREGROUND 0x10000, MB_TOPMOST 0x40000: a tray program isn't
     * the foreground one, so without the last two a box could open behind the player's windows */
    it('TRAY-13: the failure is OK with a warning, on top; the question adds Yes/No, No the default', () => {
        expect(MB_OK_WARNING).toBe(0x30 | 0x10000 | 0x40000);
        /* MB_YESNO 0x4, MB_DEFBUTTON2 0x100 */
        expect(MB_YES_NO_QUESTION).toBe(0x30 | 0x10000 | 0x40000 | 0x4 | 0x100);
    });
});

describe.runIf(LIVE)('the tray through koffi (GAMESLATE_KOFFI_NODE)', () => {
    it('TRAY-12: makes the hidden window, takes a posted menu command, and ends its loop on WM_CLOSE', () => {
        if (process.platform !== 'win32' || !KOFFI) {
            throw new Error('GAMESLATE_KOFFI_NODE is for Windows: it names a Windows koffi.node');
        }
        const koffi = loadKoffi(KOFFI, 'shows its tray icon');
        const host = bindTrayHost(koffi, WM_TRAY);
        const commands: TrayCommand[] = [];
        const logs: string[] = [];
        let tray: TrayWindow | null = null;
        const hwnd = host.createWindow('GameSlateTrayTest', 'GameSlate tray test', (_h, m, w, l) =>
            tray ? tray.handle(m, w, l) : null,
        );
        try {
            expect(hwnd).not.toBe(0n);
            host.startHeartbeat(hwnd, 500);
            tray = new TrayWindow(host.api, {
                hwnd,
                /* no icon file here: Windows shows a blank one, which is enough to add */
                icon: 0n,
                tip: 'GameSlate tray test',
                taskbarCreated: host.registerMessage('TaskbarCreated'),
                status: () => 'Waiting for a game',
                onCommand: c => commands.push(c),
                log: l => logs.push(l),
            });
            /* a runner may have no taskbar: a refusal is logged (TRAY-09), never thrown */
            tray.showIcon();
            expect(host.api.postMessage(hwnd, WM_COMMAND, BigInt(MENU_IDS.quit), 0n)).toBe(true);
            expect(host.api.postMessage(hwnd, WM_CLOSE, 0n, 0n)).toBe(true);
            host.runMessageLoop();
            expect(commands).toEqual(['quit']);
            expect(tray.iconShown).toBe(false);
        } finally {
            host.release();
        }
    }, 60_000);
});
