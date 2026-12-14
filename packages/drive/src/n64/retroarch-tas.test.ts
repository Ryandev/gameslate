import { describe, expect, it } from 'vitest';
import { attractMovie } from './attract.js';
import { N64_CORES, type N64Core } from './n64-cores.js';
import { retroArchPakOptions, retroArchPlan } from './retroarch-tas.js';

function core(id: string): N64Core {
    const found = N64_CORES[id];
    if (!found) throw new Error(id);
    return found;
}
const mupen = core('mupen64plus_next');
const parallel = core('parallel_n64');

describe("a RetroArch replay's pak", () => {
    it("sets the core's player 1 pak option to the movie's", () => {
        expect(retroArchPakOptions(mupen, 'memory', { x: '1' })).toEqual({
            x: '1',
            'mupen64plus-pak1': 'memory',
        });
        expect(retroArchPakOptions(parallel, 'rumble', {})).toEqual({
            'parallel-n64-pak1': 'rumble',
        });
        expect(retroArchPakOptions(mupen, 'none', { 'mupen64plus-pak1': 'none' })).toEqual({
            'mupen64plus-pak1': 'none',
        });
    });

    it('leaves the options alone for a movie that records no pak', () => {
        expect(retroArchPakOptions(mupen, undefined, { 'mupen64plus-pak1': 'memory' })).toEqual({
            'mupen64plus-pak1': 'memory',
        });
    });

    /* an --options pak under a movie that records none would replay a pak the movie never had */
    it.each([
        ['none', 'memory'],
        ['memory', 'rumble'],
    ] as const)("refuses a movie's %s pak that --options sets to %s", (pak, given) => {
        expect(() => retroArchPakOptions(mupen, pak, { 'mupen64plus-pak1': given })).toThrow(
            /the movie's pak is .* but --options sets mupen64plus-pak1/,
        );
    });

    it('refuses a core with no player 1 pak option', () => {
        const bare: N64Core = { ...mupen, name: 'bare', options: {} };
        expect(() => retroArchPakOptions(bare, 'none', {})).toThrow(/no player 1 pak option/);
    });
});

describe('planning a RetroArch replay from the command line', () => {
    const rom = Buffer.alloc(0x1000);
    rom.writeUInt32BE(0x80371240, 0);
    const SHA1 = 'ab'.repeat(20);
    const RA: Array<[string, string]> = [
        ['retroarch', '/home/user/RetroArch.AppImage'],
        ['core', '/home/user/cores/mupen64plus_next_libretro.so'],
    ];
    const attract = (flags: Array<[string, string]>) =>
        attractMovie({
            length: '2400',
            rom,
            romSha1: SHA1,
            flags: new Map([...RA, ['every', '800'], ...flags]),
            after: undefined,
            read: () => Buffer.alloc(0),
        });
    const plan = (
        movieFile: Buffer,
        targets: readonly number[],
        flags: Array<[string, string]>,
        files: Record<string, string> = {},
    ) =>
        retroArchPlan({
            retroarch: '/home/user/RetroArch.AppImage',
            core: '/home/user/cores/mupen64plus_next_libretro.so',
            movieFile,
            rom: '/home/user/rom.z64',
            romSha1: SHA1,
            targets,
            flags: new Map(flags),
            read: file => {
                const text = files[file];
                if (text === undefined) throw new Error(`ENOENT: ${file}`);
                return text;
            },
            log: () => {},
        });

    it('refuses --host pc: N64 runs stay on Windows', () => {
        const run = attract([]);
        expect(() => plan(run.movieFile, run.targets, [...RA, ['host', 'pc']])).toThrow(
            /--host pc replays PlayStation movies only/,
        );
    });

    it("gives an attract run's --pak and its --every frames to the replay", () => {
        const run = attract([['pak', 'memory']]);
        const { opts, targets } = plan(run.movieFile, run.targets, [...RA, ['pak', 'memory']]);
        expect(opts.coreOptions['mupen64plus-pak1']).toBe('memory');
        expect(targets).toEqual([800, 1600, 2400]);
        expect(opts.frames).toHaveLength(2400);
    });

    /* `drive tas --retroarch` of an attract movie reads the pak from the movie and files beside it */
    it('plans the same replay and snapshot folder for drive tas as for drive attract', () => {
        const { movieFile } = attract([['pak', 'memory']]);
        const options = { 'opts.cfg': 'mupen64plus-cpucore = "pure_interpreter"\n' };
        const fromAttract = plan(
            movieFile,
            [800],
            [...RA, ['every', '800'], ['pak', 'memory'], ['options', 'opts.cfg']],
            options,
        );
        const fromTas = plan(movieFile, [800], [...RA, ['options', 'opts.cfg']], options);
        const bare = plan(movieFile, [800], RA);
        expect(fromTas.opts.coreOptions['mupen64plus-pak1']).toBe('memory');
        expect(fromTas.opts.snapshotDir).toBe(fromAttract.opts.snapshotDir);
        expect(bare.opts.snapshotDir).not.toBe(fromAttract.opts.snapshotDir);
    });

    it('refuses --options that give the movie another pak', () => {
        const { movieFile } = attract([]);
        expect(() =>
            plan(movieFile, [800], [...RA, ['options', 'o.cfg']], {
                'o.cfg': 'mupen64plus-pak1 = "memory"\n',
            }),
        ).toThrow(/the movie's pak is none/);
    });

    it('passes --opposite-c allow to the replay, and refuses it by default', () => {
        const { movieFile } = attract([]);
        expect(plan(movieFile, [800], RA).opts.allowOppositeC).toBe(false);
        expect(plan(movieFile, [800], [...RA, ['opposite-c', 'allow']]).opts.allowOppositeC).toBe(
            true,
        );
    });

    it("plays the targets in order without reordering the caller's list", () => {
        const { movieFile } = attract([]);
        const asked = [1600, 800, 2400];
        expect(plan(movieFile, asked, RA).targets).toEqual([800, 1600, 2400]);
        expect(asked).toEqual([1600, 800, 2400]);
    });
});
