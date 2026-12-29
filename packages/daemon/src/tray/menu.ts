import {
    FACTORY_RESET_NAME,
    FACTORY_RESET_QUESTION as QUESTION_TEXT,
} from '../pairing/factory-reset-words.js';
import { PRODUCT_NAME } from '../brand.js';

/*
 * What the Windows tray icon offers (docs/specs/windows-tray.md): the right-click menu, its status
 * line, and which command a click asks for. Pure, so it's tested on Linux; the window that shows
 * it is tray-window.ts, and the user32 calls are tray-user32.ts.
 */

/** What a click on the tray icon or its menu asks GameSlate to do. */
export const TRAY_COMMANDS = ['open', 'connect', 'restart', 'factory-reset', 'quit'] as const;
export type TrayCommand = (typeof TRAY_COMMANDS)[number];

/** The menu's ids, as WM_COMMAND and TrackPopupMenu carry them (0 means nothing was chosen). */
export const MENU_IDS: Readonly<Record<TrayCommand, number>> = {
    open: 1,
    restart: 2,
    quit: 3,
    'factory-reset': 4,
    connect: 5,
};

/** What the tray's message box asks before Factory reset acts (PAIRING-18, TRAY-13): the PC's
 * own page asks the same. */
export const FACTORY_RESET_QUESTION = {
    caption: FACTORY_RESET_NAME,
    text: QUESTION_TEXT,
} as const;

/** What the tray says when a reset the player said Yes to failed (TRAY-13): the core's own words
 * only, as the error's may carry anything; why it failed is in GameSlate.log. */
export const FACTORY_RESET_FAILED = {
    caption: FACTORY_RESET_NAME,
    text: `${PRODUCT_NAME} couldn't be reset: see its log.`,
} as const;

/** What a command came to: done, refused as GameSlate stops, or a Factory reset that failed,
 * which the player must be told. */
export type TrayOutcome = 'done' | 'stopping' | 'reset-failed';

export type TrayMenuItem =
    | { kind: 'status'; label: string }
    | { kind: 'separator' }
    | { kind: 'command'; command: TrayCommand; label: string; isDefault: boolean };

/** The status line: the game GameSlate is reading, by its display name, or that it waits. */
export function statusLine(gameTitle: string | null): string {
    return gameTitle === null ? 'Waiting for a game' : `Watching ${gameTitle}`;
}

/** The one name of the way in for a phone or tablet, the tray's and the page's button alike
 * (FIRSTRUN-03); never "Add a device", which is pairing. */
export const CONNECT_LABEL = 'Connect a phone or tablet';

/** The right-click menu, in the maintainer's order (TRAY-03), with Factory reset before Quit
 * (TRAY-13). "Open" is the left click's action, so it's the menu's default item (drawn bold), as
 * Windows' own tray icons do. */
export function trayMenu(status: string): TrayMenuItem[] {
    return [
        { kind: 'status', label: status },
        { kind: 'separator' },
        { kind: 'command', command: 'open', label: `Open ${PRODUCT_NAME}`, isDefault: true },
        { kind: 'command', command: 'connect', label: CONNECT_LABEL, isDefault: false },
        { kind: 'command', command: 'restart', label: `Restart ${PRODUCT_NAME}`, isDefault: false },
        { kind: 'command', command: 'factory-reset', label: 'Factory reset…', isDefault: false },
        { kind: 'command', command: 'quit', label: `Quit ${PRODUCT_NAME}`, isDefault: false },
    ];
}

/** The command a menu id stands for, or null for none (0: the menu was closed unchosen). */
export function commandOfMenuId(id: number): TrayCommand | null {
    for (const [command, menuId] of Object.entries(MENU_IDS)) {
        if (menuId === id && isTrayCommand(command)) return command;
    }
    return null;
}

export const isTrayCommand = (value: unknown): value is TrayCommand =>
    TRAY_COMMANDS.some(command => command === value);

/* Shared between the daemon's thread and the tray's: an Int32 length, then UTF-16 code units. */
const STATUS_MAX_CHARS = 256;
const HEADER_BYTES = 4;

/** A buffer the daemon's thread writes the status line into and the tray's thread reads. */
export const newStatusBuffer = (): SharedArrayBuffer =>
    new SharedArrayBuffer(HEADER_BYTES + STATUS_MAX_CHARS * 2);

/** Writes `text` (cut to the buffer's length) for the tray's thread to read. */
export function writeStatus(buffer: SharedArrayBuffer, text: string): void {
    const chars = new Uint16Array(buffer, HEADER_BYTES);
    const kept = text.slice(0, chars.length);
    for (let i = 0; i < kept.length; i++) chars[i] = kept.charCodeAt(i);
    Atomics.store(new Int32Array(buffer, 0, 1), 0, kept.length);
}

/** The status line last written. A line read while it's being rewritten may mix the two; the
 * next menu reads it whole (the status changes when a game starts or stops, a menu is a click). */
export function readStatus(buffer: SharedArrayBuffer): string {
    const length = Atomics.load(new Int32Array(buffer, 0, 1), 0);
    return String.fromCharCode(...new Uint16Array(buffer, HEADER_BYTES, length));
}

/**
 * The daemon's side of the commands: open the page, factory reset (asked already, in the tray's
 * message box), or stop for a restart or a quit, each at most once (a second Quit while the
 * first stops does nothing). `stop` is the daemon's own shutdown.
 */
export class TrayCommands {
    private stopping = false;

    constructor(
        private readonly actions: {
            openPage: () => void;
            /** the PC's own ask for the Connect card (FIRSTRUN-03, 04) */
            connect: () => void;
            factoryReset: () => void;
            restart: () => void;
            quit: () => void;
            log: (line: string) => void;
        },
    ) {}

    run(command: TrayCommand): TrayOutcome {
        if (this.stopping) {
            this.actions.log(`[tray] ${command}: ${PRODUCT_NAME} is already stopping`);
            return 'stopping';
        }
        switch (command) {
            case 'open':
                this.actions.openPage();
                return 'done';
            case 'connect':
                this.actions.log('[tray] Connect a phone or tablet');
                this.actions.connect();
                return 'done';
            case 'factory-reset':
                return this.factoryReset();
            case 'restart':
                this.stopping = true;
                this.actions.log(`[tray] Restart ${PRODUCT_NAME}`);
                this.actions.restart();
                return 'done';
            case 'quit':
                this.stopping = true;
                this.actions.log(`[tray] Quit ${PRODUCT_NAME}`);
                this.actions.quit();
                return 'done';
        }
    }

    /* a store that can't be written is said in the log, and to the player by the tray (tray.ts);
     * it never stops GameSlate */
    private factoryReset(): TrayOutcome {
        try {
            this.actions.factoryReset();
        } catch (e) {
            /* Recovered: a failed reset is logged and the menu's outcome reports it, so the
             * player is told */
            this.actions.log(
                `[tray] Factory reset failed: ${e instanceof Error ? e.message : String(e)}`,
            );
            return 'reset-failed';
        }
        this.actions.log(
            '[tray] Factory reset: every device, the primary one too, and every pending code is removed',
        );
        return 'done';
    }
}
