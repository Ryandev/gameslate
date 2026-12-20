import { describe, expect, it, vi } from 'vitest';
import type { ConsoleImage, ConsoleMemory, Os, Platform } from '@gameslate/sources';
import {
    openProcess,
    UnclaimedConsoles,
    type OpenedProcess,
    type UnclaimedConsoleDeps,
} from './unclaimed-console.js';

type Attach = ConsoleImage['attach'];

/* a console whose game is on `pid`s' command lines, attaching as `attach` says; a game.bad
 * there can't be read */
function consoleWith(attach: Attach, asked: Array<number | undefined> = []): Platform {
    const platform: Platform = {
        id: 'test',
        label: 'Test Console',
        ownsBuildId: () => true,
        identify: (args, pid) => {
            asked.push(pid);
            if (args.includes('game.bad')) throw new Error('EIO: i/o error');
            return args.includes('game.img')
                ? {
                      platform,
                      buildId: 'TEST.1',
                      path: '/home/user/game.img',
                      sha1: () => Promise.resolve(''),
                      withRamAnchor: () => {
                          throw new Error('no anchors');
                      },
                      unverifiedRevision: () => null,
                      attach,
                  }
                : null;
        },
    };
    return platform;
}

const memory = { buildId: 'TEST.1' } as ConsoleMemory;

function harness(options: {
    attach: Attach;
    enabled?: boolean;
    args?: Record<number, string[]>;
    /** whether the process can be opened, each time it's asked */
    opens?: () => boolean;
}) {
    const lines: string[] = [];
    const opened: number[] = [];
    const closed: number[] = [];
    const asked: Array<number | undefined> = [];
    const args = options.args ?? { 10: ['emu', 'game.img'] };
    const deps: UnclaimedConsoleDeps = {
        enabled: () => options.enabled ?? true,
        say: line => lines.push(line),
        platforms: [consoleWith(options.attach, asked)],
        argumentsOf: pid => {
            const found = args[pid];
            if (!found) throw new Error(`ENOENT: /proc/${pid}/cwd`);
            return found;
        },
        open: (pid): OpenedProcess | null => {
            if (options.opens && !options.opens()) return null;
            opened.push(pid);
            return {
                mem: { regions: () => [], read: () => null },
                memPath: `/proc/${pid}/mem`,
                commandLine: args[pid] ?? [],
                close: () => closed.push(pid),
            };
        },
    };
    return { unclaimed: new UnclaimedConsoles(deps), lines, opened, closed, args, asked };
}

describe('UnclaimedConsoles', () => {
    it('SETTINGS-56: says which game runs and that its RAM was found, once', () => {
        const { unclaimed, lines, closed } = harness({ attach: () => memory });
        unclaimed.check(10);
        unclaimed.check(10);
        expect(lines).toEqual([
            'Test Console game TEST.1 is running; no plugin reads it',
            'Test Console game TEST.1: its RAM was found (PID 10)',
        ]);
        expect(closed).toEqual([10]);
    });

    it("hands the platform the emulator's process: its settings may say what runs", () => {
        const { unclaimed, asked } = harness({ attach: () => memory });
        unclaimed.check(10);
        expect(asked.length).toBeGreaterThan(0);
        expect(new Set(asked)).toEqual(new Set([10]));
    });

    it('looks again while the RAM is still being searched for', () => {
        let found = false;
        const { unclaimed, lines, opened, closed } = harness({
            attach: () => (found ? memory : null),
        });
        unclaimed.check(10);
        unclaimed.check(10);
        found = true;
        unclaimed.check(10);
        unclaimed.check(10);
        expect(opened).toEqual([10, 10, 10]);
        expect(closed).toEqual([10, 10, 10]);
        expect(lines).toEqual([
            'Test Console game TEST.1 is running; no plugin reads it',
            'Test Console game TEST.1: its RAM was found (PID 10)',
        ]);
    });

    it('says why the RAM was not found, once, and lets go of the process', () => {
        const { unclaimed, lines, closed } = harness({
            attach: () => {
                throw new Error('in 2 places');
            },
        });
        unclaimed.check(10);
        unclaimed.check(10);
        expect(lines.at(-1)).toBe(
            "Test Console game TEST.1: its RAM wasn't found (PID 10): in 2 places",
        );
        expect(lines).toHaveLength(2);
        expect(closed).toEqual([10]);
    });

    it("doesn't search the game's other processes once its RAM was found", () => {
        const { unclaimed, lines, opened } = harness({
            attach: (_, commandLine) => (commandLine[0] === 'emu' ? memory : null),
            args: { 10: ['emu', 'game.img'], 11: ['runtime', 'game.img'] },
        });
        unclaimed.check(11);
        unclaimed.check(10);
        unclaimed.check(11);
        expect(opened).toEqual([11, 10]);
        expect(lines).toEqual([
            'Test Console game TEST.1 is running; no plugin reads it',
            'Test Console game TEST.1: its RAM was found (PID 10)',
        ]);
    });

    it('reads nothing while the log is off', () => {
        const { unclaimed, lines, opened } = harness({ attach: () => memory, enabled: false });
        unclaimed.check(10);
        expect(lines).toEqual([]);
        expect(opened).toEqual([]);
    });

    it('leaves a process with no console game alone', () => {
        const { unclaimed, lines, opened } = harness({
            attach: () => memory,
            args: { 12: ['bash', '-c', 'gamescope'] },
        });
        unclaimed.check(12);
        expect(lines).toEqual([]);
        expect(opened).toEqual([]);
    });

    it("tries again when the process couldn't be opened", () => {
        let tries = 0;
        const { unclaimed, lines } = harness({ attach: () => memory, opens: () => ++tries > 1 });
        unclaimed.check(10);
        unclaimed.check(10);
        expect(lines.at(-1)).toBe('Test Console game TEST.1: its RAM was found (PID 10)');
    });

    it("looks again at a process that hadn't started the emulator yet", () => {
        const { unclaimed, lines, args } = harness({
            attach: () => memory,
            args: { 13: ['bash', 'launcher'] },
        });
        unclaimed.check(13);
        args[13] = ['emu', 'game.img'];
        unclaimed.check(13);
        expect(lines.at(-1)).toBe('Test Console game TEST.1: its RAM was found (PID 13)');
    });

    it.each([
        ['has gone', { 10: ['emu', 'game.img'] }, 99],
        ["has a game whose file can't be read", { 14: ['emu', 'game.bad'] }, 14],
    ])("reads nothing, and doesn't throw, when the process %s", (_, args, pid) => {
        const { unclaimed, lines, opened } = harness({ attach: () => memory, args });
        expect(() => unclaimed.check(pid)).not.toThrow();
        expect(lines).toEqual([]);
        expect(opened).toEqual([]);
    });
});

describe('openProcess', () => {
    const reader = () => ({ close: vi.fn(), sharedReadableRegions: () => [], read: () => null });
    const osOf = (open: ReturnType<typeof reader>, commandLine: () => string[]) =>
        ({
            processes: {
                openMemory: () => open,
                memoryFile: () => '/proc/7/mem',
                commandLine,
            },
        }) as unknown as Os;

    it("lets go of the OS's handle when what is asked of it after the open throws", () => {
        const handle = reader();
        const os = osOf(handle, () => {
            throw new Error('gone');
        });
        expect(() => openProcess(7, os)).toThrow('gone');
        expect(handle.close).toHaveBeenCalledOnce();
    });

    it('keeps the handle open for the caller, who closes it', () => {
        const handle = reader();
        const opened = openProcess(
            7,
            osOf(handle, () => ['emu']),
        );
        expect(handle.close).not.toHaveBeenCalled();
        opened?.close();
        expect(handle.close).toHaveBeenCalledOnce();
    });
});
