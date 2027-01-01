import { RESTART_REFUSALS } from '../cli/stop.js';
import { describe, expect, it } from 'vitest';
import {
    MENU_IDS,
    FACTORY_RESET_FAILED,
    REFUSALS_TOLD,
    FACTORY_RESET_QUESTION,
    type TrayCommand,
} from './menu.js';
import {
    IDYES,
    NIN_KEYSELECT,
    NIN_SELECT,
    TrayWindow,
    WM_CLOSE,
    WM_COMMAND,
    WM_CONTEXTMENU,
    WM_DESTROY,
    WM_NULL,
    WM_NOT_RESTARTED,
    WM_PAIRING_NOT_RESET,
    WM_TRAY,
    type MenuEntry,
    type TrayApi,
} from './window.js';

/*
 * The tray icon's window and menu (docs/specs/windows-tray.md), on a fake user32 that records
 * every call in order and answers as told.
 */

const HWND = 0x1234n;
const MENU = 0x77n;
const ICON = 0x99n;
const TASKBAR_CREATED = 0xc123;

function fakeApi(
    answers: {
        addIcon?: boolean[];
        setVersion?: boolean;
        chosen?: number;
        menu?: bigint;
        /** the message box's answers, in turn */
        asked?: number[];
        /** what the failure's box answers: 1 (OK), or 0 when Windows showed none */
        warned?: number;
    } = {},
) {
    const calls: string[] = [];
    const items: MenuEntry[] = [];
    const adds = [...(answers.addIcon ?? [true])];
    const asked = [...(answers.asked ?? [])];
    const api: TrayApi = {
        addIcon: (h, icon, tip) => {
            calls.push(`addIcon ${h} ${icon} ${tip}`);
            return adds.shift() ?? true;
        },
        setVersion: h => (calls.push(`setVersion ${h}`), answers.setVersion ?? true),
        removeIcon: h => (calls.push(`removeIcon ${h}`), true),
        createPopupMenu: () => (calls.push('createPopupMenu'), answers.menu ?? MENU),
        appendMenu: (m, item) => (items.push(item), calls.push(`appendMenu ${m}`), true),
        setDefaultItem: (m, id) => (calls.push(`setDefaultItem ${m} ${id}`), true),
        setForegroundWindow: h => (calls.push(`setForegroundWindow ${h}`), true),
        trackPopupMenu: (m, x, y, h) => {
            calls.push(`trackPopupMenu ${m} ${x},${y} ${h}`);
            return answers.chosen ?? 0;
        },
        destroyMenu: m => (calls.push(`destroyMenu ${m}`), true),
        postMessage: (h, msg) => (calls.push(`postMessage ${h} ${msg}`), true),
        destroyWindow: h => (calls.push(`destroyWindow ${h}`), true),
        postQuitMessage: code => void calls.push(`postQuitMessage ${code}`),
        askYesNo: (h, text, caption) => {
            calls.push(`askYesNo ${h} ${caption}: ${text}`);
            const answer = asked.shift();
            if (answer === undefined) throw new Error('the test gave no answer for the question');
            return answer;
        },
        warn: (h, text, caption) => {
            calls.push(`warn ${h} ${caption}: ${text}`);
            return answers.warned ?? 1;
        },
        lastError: () => 1400,
    };
    return { api, calls, items };
}

function trayOn(api: TrayApi, status = 'Waiting for a game') {
    const commands: TrayCommand[] = [];
    const logs: string[] = [];
    const tray = new TrayWindow(api, {
        hwnd: HWND,
        icon: ICON,
        tip: 'Mabel',
        taskbarCreated: TASKBAR_CREATED,
        status: () => status,
        onCommand: c => commands.push(c),
        log: l => logs.push(l),
    });
    return { tray, commands, logs };
}

/* NOTIFYICON_VERSION_4: the event in lParam's low word (the icon id above it), the position in wParam */
const iconEvent = (event: number, x = 0, y = 0) =>
    [
        WM_TRAY,
        (BigInt(y & 0xffff) << 16n) | BigInt(x & 0xffff),
        (1n << 16n) | BigInt(event),
    ] as const;

describe('the menu', () => {
    it('TRAY-03, TRAY-04, FIRSTRUN-03: a right-click shows the menu at the click, with the status read then, the status line greyed', () => {
        const { api, calls, items } = fakeApi();
        const { tray } = trayOn(api, 'Watching Castlevania: Symphony of the Night');
        expect(tray.handle(...iconEvent(WM_CONTEXTMENU, 1800, -20))).toBe(0n);
        expect(items).toEqual([
            {
                kind: 'text',
                id: 0,
                label: 'Watching Castlevania: Symphony of the Night',
                enabled: false,
            },
            { kind: 'separator' },
            { kind: 'text', id: MENU_IDS.open, label: 'Open Mabel', enabled: true },
            {
                kind: 'text',
                id: MENU_IDS.connect,
                label: 'Connect a phone or tablet',
                enabled: true,
            },
            { kind: 'text', id: MENU_IDS.restart, label: 'Restart Mabel', enabled: true },
            {
                kind: 'text',
                id: MENU_IDS['factory-reset'],
                label: 'Factory reset…',
                enabled: true,
            },
            { kind: 'text', id: MENU_IDS.quit, label: 'Quit Mabel', enabled: true },
        ]);
        expect(calls).toContain(`setDefaultItem ${MENU} ${MENU_IDS.open}`);
        expect(calls).toContain(`trackPopupMenu ${MENU} 1800,-20 ${HWND}`);
    });

    it('TRAY-03: SetForegroundWindow before the menu, WM_NULL after it, and the menu destroyed', () => {
        const { api, calls } = fakeApi();
        trayOn(api).tray.handle(...iconEvent(WM_CONTEXTMENU));
        const at = (prefix: string) => calls.findIndex(c => c.startsWith(prefix));
        expect(at('setForegroundWindow')).toBeGreaterThan(at('appendMenu'));
        expect(at('trackPopupMenu')).toBeGreaterThan(at('setForegroundWindow'));
        expect(calls[at('trackPopupMenu') + 1]).toBe(`postMessage ${HWND} ${WM_NULL}`);
        expect(calls.at(-1)).toBe(`destroyMenu ${MENU}`);
    });

    it.each([
        ['open', MENU_IDS.open],
        ['restart', MENU_IDS.restart],
        ['quit', MENU_IDS.quit],
    ] as const)('TRAY-05, TRAY-06: choosing %s in the menu asks for it', (command, id) => {
        const { api } = fakeApi({ chosen: id });
        const { tray, commands } = trayOn(api);
        tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(commands).toEqual([command]);
    });

    it('TRAY-03: a menu closed unchosen asks for nothing', () => {
        const { api } = fakeApi({ chosen: 0 });
        const { tray, commands } = trayOn(api);
        tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(commands).toEqual([]);
    });

    it("TRAY-09: a menu Windows won't make is logged, and nothing else happens", () => {
        const { api, calls } = fakeApi({ menu: 0n });
        const { tray, logs } = trayOn(api);
        tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(logs).toEqual(['[tray] Windows made no menu (error 1400)']);
        expect(calls).toEqual(['createPopupMenu']);
    });
});

describe('clicks and commands', () => {
    it('TRAY-02: a left click, or Enter on the icon, opens Mabel', () => {
        const { api } = fakeApi();
        const { tray, commands } = trayOn(api);
        tray.handle(...iconEvent(NIN_SELECT));
        tray.handle(...iconEvent(NIN_KEYSELECT));
        expect(commands).toEqual(['open', 'open']);
    });

    it('TRAY-12: a menu command posted to the window (WM_COMMAND) is acted on', () => {
        const { api } = fakeApi();
        const { tray, commands } = trayOn(api);
        expect(tray.handle(WM_COMMAND, BigInt(MENU_IDS.restart), 0n)).toBe(0n);
        tray.handle(WM_COMMAND, 0n, 0n);
        expect(commands).toEqual(['restart']);
    });

    it("TRAY-06: WM_CLOSE takes the icon down and destroys the window, and WM_DESTROY ends the thread's loop", () => {
        const { api, calls } = fakeApi();
        const { tray } = trayOn(api);
        tray.showIcon();
        tray.handle(WM_CLOSE, 0n, 0n);
        expect(calls.slice(2)).toEqual([`removeIcon ${HWND}`, `destroyWindow ${HWND}`]);
        expect(tray.iconShown).toBe(false);
        tray.handle(WM_DESTROY, 0n, 0n);
        expect(calls.at(-1)).toBe('postQuitMessage 0');
    });

    it("TRAY-06, TRAY-09: an icon Windows won't take out, or a window it won't close, is said in the log", () => {
        const { api } = fakeApi();
        const refusing: TrayApi = { ...api, removeIcon: () => false, destroyWindow: () => false };
        const { tray, logs } = trayOn(refusing);
        tray.showIcon();
        tray.handle(WM_CLOSE, 0n, 0n);
        expect(logs).toEqual([
            "[tray] Windows didn't take Mabel's icon out of the tray (error 1400)",
            "[tray] Windows didn't close the tray's window (error 1400)",
        ]);
    });

    it('TRAY-03, TRAY-09: a menu line or default Windows refuses is said in the log', () => {
        const { api } = fakeApi();
        const refusing: TrayApi = {
            ...api,
            appendMenu: (_m, item) => item.kind !== 'text' || item.id !== MENU_IDS.restart,
            setDefaultItem: () => false,
        };
        const { tray, logs } = trayOn(refusing);
        tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(logs).toEqual([
            '[tray] Windows didn\'t make "Open Mabel" the menu\'s default (error 1400)',
            '[tray] Windows left "Restart Mabel" out of the menu (error 1400)',
        ]);
    });

    it('TRAY-02: other messages go to Windows (DefWindowProcW)', () => {
        const { api } = fakeApi();
        expect(trayOn(api).tray.handle(0x0001, 0n, 0n)).toBe(null);
    });
});

describe('the icon', () => {
    it('TRAY-02: is added with its tooltip', () => {
        const { api, calls } = fakeApi();
        expect(trayOn(api).tray.showIcon()).toBe(true);
        expect(calls).toEqual([`addIcon ${HWND} ${ICON} Mabel`, `setVersion ${HWND}`]);
    });

    it('TRAY-09: a refusal is logged, Mabel runs on, and the taskbar restarting puts it back', () => {
        const { api, calls } = fakeApi({ addIcon: [false, true] });
        const { tray, logs } = trayOn(api);
        expect(tray.showIcon()).toBe(false);
        expect(logs).toEqual([
            "[tray] Windows didn't put Mabel's icon in the tray (error 1400); Mabel runs on, and tries again when the taskbar restarts",
        ]);
        tray.handle(TASKBAR_CREATED, 0n, 0n);
        expect(tray.iconShown).toBe(true);
        expect(calls).toEqual([
            `addIcon ${HWND} ${ICON} Mabel`,
            `addIcon ${HWND} ${ICON} Mabel`,
            `setVersion ${HWND}`,
        ]);
    });

    it("TRAY-09: an icon added but refused version 4 counts as shown (it's taken down at the end), and is said", () => {
        const { api, calls } = fakeApi({ setVersion: false });
        const { tray, logs } = trayOn(api);
        expect(tray.showIcon()).toBe(true);
        expect(logs).toEqual([
            "[tray] Windows didn't take the tray icon's version 4: its clicks won't be read (error 1400)",
        ]);
        tray.handle(WM_CLOSE, 0n, 0n);
        expect(calls).toContain(`removeIcon ${HWND}`);
    });

    it('TRAY-06: an icon never shown is not taken down at the end', () => {
        const { api, calls } = fakeApi({ addIcon: [false] });
        const { tray, logs } = trayOn(api);
        tray.showIcon();
        tray.handle(WM_CLOSE, 0n, 0n);
        expect(calls).not.toContain(`removeIcon ${HWND}`);
        expect(logs).toHaveLength(1);
    });
});

describe('Factory reset… (TRAY-13, PAIRING-18)', () => {
    const IDNO = 7;
    const RESET = MENU_IDS['factory-reset'];
    const QUESTION = `askYesNo ${HWND} ${FACTORY_RESET_QUESTION.caption}: ${FACTORY_RESET_QUESTION.text}`;

    it('chosen in the menu, asks in a message box, and resets only on Yes', () => {
        const yes = fakeApi({ chosen: RESET, asked: [IDYES] });
        const said = trayOn(yes.api);
        said.tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(yes.calls).toContain(QUESTION);
        expect(said.commands).toEqual(['factory-reset']);

        const no = fakeApi({ chosen: RESET, asked: [IDNO] });
        const kept = trayOn(no.api);
        kept.tray.handle(...iconEvent(WM_CONTEXTMENU));
        expect(no.calls).toContain(QUESTION);
        expect(kept.commands).toEqual([]);
        expect(kept.logs).toEqual([]);
    });

    it('posted to the window (WM_COMMAND), still asks first', () => {
        const { api, calls } = fakeApi({ asked: [IDNO, IDYES] });
        const { tray, commands } = trayOn(api);
        expect(tray.handle(WM_COMMAND, BigInt(RESET), 0n)).toBe(0n);
        expect(commands).toEqual([]);
        tray.handle(WM_COMMAND, BigInt(RESET), 0n);
        expect(commands).toEqual(['factory-reset']);
        expect(calls.filter(c => c === QUESTION)).toHaveLength(2);
    });

    it("a message box Windows won't show resets nothing, and says so", () => {
        const { api } = fakeApi({ asked: [0] });
        const { tray, commands, logs } = trayOn(api);
        tray.handle(WM_COMMAND, BigInt(RESET), 0n);
        expect(commands).toEqual([]);
        expect(logs).toEqual([
            '[tray] Windows showed no question for Factory reset: nothing was reset (error 1400)',
        ]);
    });

    it("asked again while its question is open (the box's loop runs the window's messages), asks nothing more", () => {
        const { api, calls } = fakeApi({ asked: [IDYES] });
        let tray: TrayWindow | null = null;
        const reentering: TrayApi = {
            ...api,
            askYesNo: (h, text, caption) => {
                tray?.handle(WM_COMMAND, BigInt(RESET), 0n);
                return api.askYesNo(h, text, caption);
            },
        };
        const on = trayOn(reentering);
        tray = on.tray;
        tray.handle(WM_COMMAND, BigInt(RESET), 0n);
        expect(calls.filter(c => c === QUESTION)).toHaveLength(1);
        expect(on.commands).toEqual(['factory-reset']);
        expect(on.logs).toEqual(['[tray] Factory reset: its question is open already']);
        /* answered, a later Reset asks again */
        expect(() => tray?.handle(WM_COMMAND, BigInt(RESET), 0n)).toThrow('no answer');
    });

    it('a question Mabel closes as it stops (WM_CLOSE in its loop) resets nothing, and is said as that, not as a Windows failure', () => {
        const { api } = fakeApi({ asked: [0] });
        let tray: TrayWindow | null = null;
        const closing: TrayApi = {
            ...api,
            askYesNo: (h, text, caption) => {
                tray?.handle(WM_CLOSE, 0n, 0n);
                return api.askYesNo(h, text, caption);
            },
        };
        const on = trayOn(closing);
        tray = on.tray;
        tray.handle(WM_COMMAND, BigInt(RESET), 0n);
        expect(on.commands).toEqual([]);
        expect(on.logs).toEqual([
            '[tray] Factory reset: Mabel stopped before it was answered; nothing was reset',
        ]);
    });

    it("the other commands don't ask", () => {
        const { api, calls } = fakeApi();
        const { tray, commands } = trayOn(api);
        tray.handle(WM_COMMAND, BigInt(MENU_IDS.quit), 0n);
        expect(commands).toEqual(['quit']);
        expect(calls.some(c => c.startsWith('askYesNo'))).toBe(false);
    });
});

describe('a Restart that was refused (STEAMENTRY-31)', () => {
    it('STEAMENTRY-31: says why in the core’s own words, and nothing for a number it doesn’t know', () => {
        const { api, calls } = fakeApi();
        const { tray } = trayOn(api);
        for (const why of REFUSALS_TOLD) {
            calls.length = 0;
            tray.handle(WM_NOT_RESTARTED, BigInt(REFUSALS_TOLD.indexOf(why)), 0n);
            expect(calls).toEqual([`warn ${HWND} Restart Mabel: ${RESTART_REFUSALS[why]}`]);
        }
        expect([...REFUSALS_TOLD].sort()).toEqual(Object.keys(RESTART_REFUSALS).sort());
        calls.length = 0;
        expect(tray.handle(WM_NOT_RESTARTED, 0xdeadn, 0n)).toBe(0n);
        expect(calls).toEqual([]);
    });
});

describe('a Factory reset that failed (TRAY-13)', () => {
    const WARNING = `warn ${HWND} Factory reset: Mabel couldn't be reset: see its log.`;

    it("says so in a message box with the core's own words, and nothing else", () => {
        expect(FACTORY_RESET_FAILED).toEqual({
            caption: 'Factory reset',
            text: "Mabel couldn't be reset: see its log.",
        });
        const { api, calls } = fakeApi();
        const { tray, commands, logs } = trayOn(api);
        /* whatever another program posts with it, the box holds only the core's words */
        expect(tray.handle(WM_PAIRING_NOT_RESET, 0xdeadn, 0xbeefn)).toBe(0n);
        expect(calls).toEqual([WARNING]);
        expect(commands).toEqual([]);
        expect(logs).toEqual([]);
    });

    it("a box Windows won't show is said in the log", () => {
        const { api } = fakeApi({ warned: 0 });
        const { tray, logs } = trayOn(api);
        tray.handle(WM_PAIRING_NOT_RESET, 0n, 0n);
        expect(logs).toEqual([
            '[tray] Windows showed no message that Factory reset failed (error 1400)',
        ]);
    });

    it('a second failure while its box is open adds no box, and is said in the log', () => {
        const { api, calls } = fakeApi();
        let tray: TrayWindow | null = null;
        const reentering: TrayApi = {
            ...api,
            warn: (h, text, caption) => {
                tray?.handle(WM_PAIRING_NOT_RESET, 0n, 0n);
                return api.warn(h, text, caption);
            },
        };
        const on = trayOn(reentering);
        tray = on.tray;
        tray.handle(WM_PAIRING_NOT_RESET, 0n, 0n);
        expect(calls.filter(c => c === WARNING)).toHaveLength(1);
        expect(on.logs).toEqual([
            '[tray] Factory reset failed again, or as another message was open',
        ]);
        /* closed, a later failure shows again */
        tray.handle(WM_PAIRING_NOT_RESET, 0n, 0n);
        expect(calls.filter(c => c === WARNING)).toHaveLength(2);
    });

    it('a box Mabel closes as it stops is said as that, not as a Windows failure', () => {
        const { api } = fakeApi({ warned: 0 });
        let tray: TrayWindow | null = null;
        const closing: TrayApi = {
            ...api,
            warn: (h, text, caption) => {
                tray?.handle(WM_CLOSE, 0n, 0n);
                return api.warn(h, text, caption);
            },
        };
        const on = trayOn(closing);
        tray = on.tray;
        tray.handle(WM_PAIRING_NOT_RESET, 0n, 0n);
        expect(on.logs).toEqual([
            '[tray] Factory reset failed: Mabel stopped before its message was closed',
        ]);
    });
});
