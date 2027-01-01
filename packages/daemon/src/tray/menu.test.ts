import { describe, expect, it } from 'vitest';
import {
    commandOfMenuId,
    MENU_IDS,
    newStatusBuffer,
    readStatus,
    statusLine,
    TRAY_COMMANDS,
    TrayCommands,
    trayMenu,
    writeStatus,
} from './menu.js';

/* The tray's menu, status line and commands (docs/specs/windows-tray.md), pure. */

describe('the status line', () => {
    it("TRAY-04: names the game Mabel watches by its display name, or says it's waiting", () => {
        expect(statusLine('Castlevania: Symphony of the Night')).toBe(
            'Watching Castlevania: Symphony of the Night',
        );
        expect(statusLine(null)).toBe('Waiting for a game');
    });

    it("TRAY-04: crosses to the tray's thread through a shared buffer, a long title cut to fit", () => {
        const buffer = newStatusBuffer();
        expect(readStatus(buffer)).toBe('');
        writeStatus(buffer, 'Watching Castlevania: Symphony of the Night');
        expect(readStatus(buffer)).toBe('Watching Castlevania: Symphony of the Night');
        writeStatus(buffer, 'Waiting for a game');
        expect(readStatus(buffer)).toBe('Waiting for a game');
        const long = `Watching ${'é'.repeat(400)}`;
        writeStatus(buffer, long);
        expect(readStatus(buffer)).toBe(long.slice(0, 256));
    });
});

describe('the menu', () => {
    it('TRAY-03, TRAY-13, FIRSTRUN-03: the status line (not clickable), then Open, Connect a phone or tablet, Restart, Factory reset… and Quit, in that order, with no Start with Windows', () => {
        expect(trayMenu('Waiting for a game')).toEqual([
            { kind: 'status', label: 'Waiting for a game' },
            { kind: 'separator' },
            { kind: 'command', command: 'open', label: 'Open Mabel', isDefault: true },
            {
                kind: 'command',
                command: 'connect',
                label: 'Connect a phone or tablet',
                isDefault: false,
            },
            { kind: 'command', command: 'restart', label: 'Restart Mabel', isDefault: false },
            {
                kind: 'command',
                command: 'factory-reset',
                label: 'Factory reset…',
                isDefault: false,
            },
            { kind: 'command', command: 'quit', label: 'Quit Mabel', isDefault: false },
        ]);
    });

    it('TRAY-03: menu ids map to commands, and 0 (closed unchosen) or an unknown id to none', () => {
        for (const command of TRAY_COMMANDS) {
            expect(commandOfMenuId(MENU_IDS[command])).toBe(command);
        }
        expect(new Set(Object.values(MENU_IDS)).size).toBe(TRAY_COMMANDS.length);
        expect(commandOfMenuId(0)).toBe(null);
        expect(commandOfMenuId(99)).toBe(null);
    });
});

describe('TrayCommands', () => {
    function commandsWith(factoryReset: () => void = () => {}) {
        const did: string[] = [];
        const commands = new TrayCommands({
            openPage: () => did.push('open'),
            connect: () => did.push('connect'),
            factoryReset: () => {
                factoryReset();
                did.push('factory-reset');
            },
            restart: () => did.push('restart'),
            quit: () => did.push('quit'),
            log: line => did.push(line),
        });
        return { commands, did };
    }

    it('TRAY-02, TRAY-05, TRAY-06: open opens the page, restart and quit stop Mabel', () => {
        const { commands, did } = commandsWith();
        commands.run('open');
        commands.run('open');
        commands.run('quit');
        expect(did).toEqual(['open', 'open', '[tray] Quit Mabel', 'quit']);
        const second = commandsWith();
        second.commands.run('restart');
        expect(second.did).toEqual(['[tray] Restart Mabel', 'restart']);
    });

    it('TRAY-05, TRAY-06: once stopping, a second Restart or Quit does nothing, but a Quit while it restarts quits', () => {
        const { commands, did } = commandsWith();
        commands.run('restart');
        commands.run('restart');
        commands.run('quit');
        commands.run('quit');
        commands.run('restart');
        commands.run('open');
        expect(did.filter(d => d === 'restart' || d === 'quit' || d === 'open')).toEqual([
            'restart',
            'quit',
        ]);
        expect(did.at(-1)).toBe('[tray] open: Mabel is already stopping');
    });

    it('TRAY-13: Factory reset resets and says so in the log, and Mabel runs on', () => {
        const { commands, did } = commandsWith();
        expect(commands.run('factory-reset')).toBe('done');
        commands.run('open');
        expect(did).toEqual([
            'factory-reset',
            '[tray] Factory reset: every device, the primary one too, and every pending code is removed',
            'open',
        ]);
    });

    it("TRAY-13: a Factory reset that fails is said in the log, never as done, comes back as failed for the tray to say, and doesn't stop Mabel", () => {
        const { commands, did } = commandsWith(() => {
            throw new Error('EACCES: pairing.json');
        });
        expect(commands.run('factory-reset')).toBe('reset-failed');
        commands.run('open');
        expect(did).toEqual(['[tray] Factory reset failed: EACCES: pairing.json', 'open']);
    });

    it('TRAY-13: once stopping, Factory reset does nothing', () => {
        const { commands, did } = commandsWith();
        commands.run('quit');
        expect(commands.run('factory-reset')).toBe('stopping');
        expect(did).not.toContain('factory-reset');
        expect(did.at(-1)).toBe('[tray] factory-reset: Mabel is already stopping');
    });
});
