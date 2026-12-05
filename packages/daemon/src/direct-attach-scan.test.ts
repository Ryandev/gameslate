import fs from 'node:fs';
import type { GamePlugin } from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';

/* Review fix: one matching process that couldn't be read (an emulator whose RAM wasn't found, a
 * wrapper script with the ROM on its command line) threw out of the scan, so later processes were
 * never tried and the player was never told. */

const plugin: GamePlugin = {
    gameId: 'oot',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map([['CZLE.2', { region: 'us' }]]),
    executableHints: [],
    createSession: () => null,
};

vi.mock('./process-match.js', () => ({ matchPluginForPid: () => ({ plugin, n64Rom: {} }) }));
vi.mock('@gameslate/sources', () => ({
    /* 103 is a launch wrapper: this daemon's own script, with the game's ROM after it */
    readCommandLine: (pid: number) =>
        pid === 103
            ? ['node', process.argv[1], 'run', '--', 'emu', 'game.z64']
            : ['emu', 'game.z64'],
    LinuxProcMemoryReader: { open: (pid: number) => ({ pid }) },
    openPluginSession: (_p: unknown, reader: { pid: number }) => {
        if (reader.pid === 101) throw new Error("the game's RAM is in 2 places");
        return { poll: () => null, close: () => {} };
    },
}));

const { DirectAttach, isGameSlateProcess } = await import('./direct-attach.js');

describe('DirectAttach scan', () => {
    it('tries the next process when one fails to attach, and reports why', () => {
        let pids = ['101', '102'];
        vi.spyOn(fs, 'readdirSync').mockImplementation(((p: string) =>
            p === '/proc' ? pids : []) as unknown as typeof fs.readdirSync);
        vi.spyOn(fs, 'statSync').mockReturnValue({ uid: process.getuid?.() ?? 0 } as fs.Stats);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const lines: string[] = [];
        const unsupported: Array<string | null> = [];
        const daemon = {
            hasIpcBridge: () => false,
            ingestGameState: () => {},
            ingestGameStopped: () => {},
            reportUnsupported: (r: string | null) => unsupported.push(r),
        };
        const direct = new DirectAttach(daemon, [plugin], line => lines.push(line));
        direct.pollTick();
        expect(lines).toEqual(['Attached directly to oot (PID 102)']);
        pids = ['101'];
        new DirectAttach(daemon, [plugin], line => lines.push(line)).pollTick();
        expect(unsupported).toEqual(["oot: the game's RAM is in 2 places"]);
    });

    it("never attaches to GameSlate's own launch wrapper, which carries the ROM and RAM copies", () => {
        vi.spyOn(fs, 'readdirSync').mockImplementation(((p: string) =>
            p === '/proc' ? ['103', '102'] : []) as unknown as typeof fs.readdirSync);
        vi.spyOn(fs, 'statSync').mockReturnValue({ uid: process.getuid?.() ?? 0 } as fs.Stats);
        const lines: string[] = [];
        const daemon = {
            hasIpcBridge: () => false,
            ingestGameState: () => {},
            ingestGameStopped: () => {},
            reportUnsupported: () => {},
        };
        new DirectAttach(daemon, [plugin], line => lines.push(line)).pollTick();
        expect(lines).toEqual(['Attached directly to oot (PID 102)']);
    });

    it.each([
        ['a launch wrapper', ['node', '/x/gameslate.mjs', 'run', '--', 'emu', 'g.z64'], true],
        ['the emulator', ['emu', 'g.z64'], false],
        ['another node script', ['node', '/y/other.mjs', 'g.z64'], false],
    ])('tells %s apart', (_, args, expected) => {
        expect(isGameSlateProcess(args, '/x/gameslate.mjs')).toBe(expected);
    });
    it('knows nothing is GameSlate when its own script is unknown', () => {
        expect(isGameSlateProcess(['node', '/x/gameslate.mjs'], undefined)).toBe(false);
    });
});
