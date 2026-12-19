import { describe, expect, it } from 'vitest';
import { newStatusBuffer } from './tray-menu.js';
import type { TrayHost } from './tray-user32.js';
import type { TrayApi } from './tray-window.js';
import { runTrayOn, trayWorkerData, type TrayMessage } from './tray-worker.js';

/*
 * The tray's thread on a fake host (docs/specs/windows-tray.md): the order it sets Windows up in,
 * and what it tells the daemon's thread.
 */

function fakeHost(answers: { dpiAware?: boolean } = {}) {
    const calls: string[] = [];
    const api: TrayApi = {
        addIcon: () => (calls.push('addIcon'), true),
        setVersion: () => (calls.push('setVersion'), true),
        removeIcon: () => true,
        createPopupMenu: () => 1n,
        appendMenu: () => true,
        setDefaultItem: () => true,
        setForegroundWindow: () => true,
        trackPopupMenu: () => 0,
        destroyMenu: () => true,
        postMessage: () => true,
        destroyWindow: () => true,
        postQuitMessage: () => {},
        askYesNo: () => {
            throw new Error('nothing here asks a question');
        },
        warn: () => {
            throw new Error('nothing here warns');
        },
        lastError: () => 120,
    };
    const host: TrayHost = {
        api,
        makeDpiAware: () => (calls.push('makeDpiAware'), answers.dpiAware ?? true),
        createWindow: () => (calls.push('createWindow'), 0x42n),
        loadIcon: () => (calls.push('loadIcon'), 0x9n),
        destroyIcon: () => void calls.push('destroyIcon'),
        registerMessage: () => 0xc100,
        runMessageLoop: () => void calls.push('runMessageLoop'),
        startHeartbeat: () => void calls.push('startHeartbeat'),
        release: () => void calls.push('release'),
    };
    return { host, calls };
}

const data = trayWorkerData({
    koffiPath: '/home/user/GameSlate/app/koffi.node',
    iconPath: '/home/user/GameSlate/app/gameslate.ico',
    title: 'GameSlate on port 4310',
    tip: 'GameSlate',
    status: newStatusBuffer(),
});

describe('runTrayOn', () => {
    it("TRAY-03: makes the thread per-monitor DPI aware before its window, so a click's point (physical pixels) places the menu at the icon", () => {
        const { host, calls } = fakeHost();
        const sent: TrayMessage[] = [];
        runTrayOn(host, data, m => sent.push(m));
        expect(calls.indexOf('makeDpiAware')).toBe(0);
        expect(calls.indexOf('createWindow')).toBeGreaterThan(calls.indexOf('makeDpiAware'));
        expect(calls.slice(-3)).toEqual(['runMessageLoop', 'destroyIcon', 'release']);
        expect(sent).toEqual([{ type: 'ready', hwnd: String(0x42n), iconShown: true }]);
    });

    it('TRAY-03, TRAY-09: an awareness Windows refuses is said, and the tray is still made', () => {
        const { host, calls } = fakeHost({ dpiAware: false });
        const sent: TrayMessage[] = [];
        runTrayOn(host, data, m => sent.push(m));
        expect(sent[0]).toEqual({
            type: 'log',
            line: "[tray] Windows didn't make the tray DPI aware (error 120): on a scaled screen its menu may open away from the icon",
        });
        expect(calls).toContain('createWindow');
        expect(sent.at(-1)).toMatchObject({ type: 'ready' });
    });
});
