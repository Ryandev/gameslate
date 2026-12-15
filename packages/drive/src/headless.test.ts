import { afterEach, describe, expect, it, vi } from 'vitest';
import { findHeadlessEmulator, type ProcessInfo } from './headless-emulator.js';
import { headless, saveTargetOf } from './headless.js';

afterEach(() => vi.restoreAllMocks());

describe('saveTargetOf: the headless profile a save goes into', () => {
    it.each([
        ['/home/user/saves/GZLE01-zelda.gci', 'retroarch'],
        ['/home/user/saves/SAVE.GCI', 'retroarch'],
        ['/home/user/saves/534507D4', 'xenia'],
        ['/home/user/saves/534507d4/', 'xenia'],
        ['/home/user/saves/BLES00932-DEMONSS005', 'rpcs3'],
        /* eight characters, not all hex: a PS3 save folder */
        ['/home/user/saves/BLES0093', 'rpcs3'],
    ])('%s goes to %s', (src, target) => {
        expect(saveTargetOf(src)).toBe(target);
    });

    /* gs-game refuses an import when the emulator under a headless run, its core cut off, is
     * the save's target: the two names must stay the same word */
    const proc = (exe: string, ...args: string[]): ProcessInfo => ({ pid: 7, exe, args });
    it.each([
        ['/home/user/saves/BLES00932-SAVE', proc('/tmp/.mount_x/usr/bin/rpcs3', '--no-gui')],
        [
            '/home/user/saves/a.gci',
            proc('/usr/bin/retroarch', 'retroarch', '-L', '/usr/lib/libretro/dolphin_libretro.so'),
        ],
        [
            '/home/user/saves/534507D4',
            proc('/home/user/proton/files/bin/wine-preloader', 'Z:\\home\\user\\xenia_canary.exe'),
        ],
    ])("names %s's emulator as the process finder names it running", (src, running) => {
        const family = findHeadlessEmulator([running])?.emulator.split(':')[0];
        expect(family).toBe(saveTargetOf(src));
    });
});

describe('drive headless save-target', () => {
    it('prints the target alone, the line gs-game compares', async () => {
        const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
        await expect(headless(['save-target', '/home/user/saves/a.gci'])).resolves.toBe(0);
        expect(write.mock.calls).toEqual([['retroarch\n']]);
    });

    it('refuses no save, naming its usage', async () => {
        await expect(headless(['save-target'])).rejects.toThrow(/usage: .*save-target/);
    });
});
