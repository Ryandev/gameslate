import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findHeadlessEmulator, findProcessInfo, type ProcessInfo } from './headless-emulator.js';

const proc = (pid: number, exe: string, ...args: string[]): ProcessInfo => ({ pid, exe, args });

describe('findHeadlessEmulator', () => {
    it('knows RPCS3 inside its AppImage by the executable, whatever the process calls itself', () => {
        expect(
            findHeadlessEmulator([
                proc(10, '/usr/bin/gamescopereaper'),
                proc(11, '/home/user/.local/share/gameslate/node/bin/node', 'gameslate.mjs', 'run'),
                proc(12, '/home/user/Applications/rpcs3.AppImage', '--no-gui', 'EBOOT.BIN'),
                proc(13, '/tmp/.mount_ab12/usr/bin/rpcs3', '--no-gui', 'EBOOT.BIN'),
            ]),
        ).toEqual({ emulator: 'rpcs3', pid: 13 });
    });

    it('knows RetroArch and its core, though its main thread is named "Video thread"', () => {
        expect(
            findHeadlessEmulator([
                proc(20, '/usr/bin/bash', '/usr/libexec/chimera/launcher', 'ngc', 'dolphin'),
                proc(
                    21,
                    '/usr/bin/retroarch',
                    'retroarch',
                    '--appendconfig',
                    'a|b',
                    '--libretro',
                    '/usr/lib/libretro/dolphin_libretro.so',
                    'game.iso',
                ),
            ]),
        ).toEqual({ emulator: 'retroarch:dolphin', pid: 21 });
        expect(
            findHeadlessEmulator([
                proc(22, '/usr/bin/retroarch', 'retroarch', '-L', 'flycast_libretro.so', 'g.gdi'),
            ])?.emulator,
        ).toBe('retroarch:flycast');
    });

    it("knows Xenia under Wine by the program its preloader runs, not Steam's helper that names it too", () => {
        const proton =
            '/home/user/.local/share/Steam/steamapps/common/Proton - Experimental/files/lib/wine';
        const xenia = 'Z:\\home\\user\\Emulation\\roms\\xbox360\\xenia_canary.exe';
        expect(
            findHeadlessEmulator([
                proc(30, '/usr/bin/python3.13', 'python3', 'proton', 'waitforexitandrun', xenia),
                proc(
                    31,
                    `${proton}/x86_64-unix/wine-preloader`,
                    'c:\\windows\\system32\\steam.exe',
                    xenia,
                    'game.iso',
                ),
                proc(32, `${proton}/x86_64-unix/wineserver`),
                proc(33, `${proton}/i386-unix/wine64-preloader`, xenia, '/home/user/game.iso'),
            ]),
        ).toEqual({ emulator: 'xenia', pid: 33 });
        /* a program named like Xenia that isn't run by Wine */
        expect(findHeadlessEmulator([proc(34, '/usr/bin/bash', 'xenia.exe')])).toBeUndefined();
    });

    it('finds none in a native port, and refuses two and a RetroArch with no core', () => {
        expect(
            findHeadlessEmulator([proc(1, '/usr/bin/bash'), proc(2, '/opt/port/soh.elf')]),
        ).toBeUndefined();
        expect(() =>
            findHeadlessEmulator([
                proc(1, '/x/rpcs3'),
                proc(2, '/usr/bin/retroarch', 'retroarch', '-L', 'dolphin_libretro.so'),
            ]),
        ).toThrow(/more than one emulator.*rpcs3 \(1\), retroarch:dolphin \(2\)/);
        expect(() =>
            findHeadlessEmulator([proc(3, '/usr/bin/retroarch', 'retroarch', 'game.iso')]),
        ).toThrow(/started with no core/);
    });
});

describe('findProcessInfo', () => {
    it('reads the executable and arguments from /proc, and passes over a process that has gone', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proc-'));
        try {
            fs.mkdirSync(path.join(root, '42'));
            fs.writeFileSync(path.join(root, '42/cmdline'), 'retroarch\0-L\0dolphin_libretro.so\0');
            fs.symlinkSync('/usr/bin/retroarch', path.join(root, '42/exe'));
            expect(findProcessInfo(42, root)).toEqual({
                pid: 42,
                exe: '/usr/bin/retroarch',
                args: ['retroarch', '-L', 'dolphin_libretro.so'],
            });
            expect(findProcessInfo(43, root)).toBeUndefined();
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
