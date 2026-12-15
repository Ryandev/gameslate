import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    ensureRetroarchProfile,
    findRetroarch,
    HEADLESS_CFG,
    startedThroughProfile,
} from './headless-retroarch.js';

let dir: string;
let root: string;
let playerConfig: string;
let playerSaves: string;
let real: string;
let launcherCfg: string;

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-retroarch-'));
    root = path.join(dir, 'gameslate-dev/retroarch-headless');
    playerConfig = path.join(dir, '.config/retroarch');
    fs.mkdirSync(playerConfig, { recursive: true });
    fs.writeFileSync(path.join(playerConfig, 'retroarch.cfg'), 'input_player1_start = "enter"\n');
    playerSaves = path.join(dir, 'chimera/saves/ngc');
    fs.mkdirSync(path.join(playerSaves, 'User/GC'), { recursive: true });
    fs.writeFileSync(path.join(playerSaves, 'User/GC/MemoryCardA.raw'), 'player card');
    /* the "real" RetroArch: records its arguments */
    real = path.join(dir, 'bin/retroarch');
    fs.mkdirSync(path.dirname(real));
    fs.writeFileSync(
        real,
        `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > ${JSON.stringify(path.join(dir, 'args'))}\n`,
        { mode: 0o755 },
    );
    /* what ChimeraOS's launcher writes before it starts retroarch */
    launcherCfg = path.join(dir, 'chimera-retroarch.cfg');
    fs.writeFileSync(
        launcherCfg,
        `network_cmd_enable = "true"\n\nsavefile_directory = ${playerSaves}\nsavestate_directory = ${playerSaves}\n`,
    );
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const runShim = (args: string[]) =>
    spawnSync(path.join(ensureRetroarchProfile(root, playerConfig, real), 'retroarch'), args, {
        encoding: 'utf8',
    });

describe('the headless RetroArch', () => {
    it("adds its config last, with its own copy of the launcher's save folder", () => {
        const r = runShim([
            '--appendconfig',
            `${launcherCfg}|/usr/share/chimera/config/ngc.cfg`,
            '--libretro',
            '/usr/lib/libretro/dolphin_libretro.so',
            'game.iso',
        ]);
        expect(r.status, r.stderr).toBe(0);
        const runCfg = path.join(root, 'run.cfg');
        expect(fs.readFileSync(path.join(dir, 'args'), 'utf8').split('\n')).toEqual([
            '--appendconfig',
            `${launcherCfg}|/usr/share/chimera/config/ngc.cfg|${runCfg}`,
            '--libretro',
            '/usr/lib/libretro/dolphin_libretro.so',
            'game.iso',
            '',
        ]);
        const own = path.join(root, 'saves/ngc');
        expect(fs.readFileSync(runCfg, 'utf8')).toBe(
            `${HEADLESS_CFG}savefile_directory = "${own}"\nsavestate_directory = "${own}"\nscreenshot_directory = "${path.join(root, 'screenshots')}"\n`,
        );
        expect(fs.readFileSync(path.join(own, 'User/GC/MemoryCardA.raw'), 'utf8')).toBe(
            'player card',
        );
    });

    it('reads a quoted savefile_directory, as RetroArch writes one', () => {
        fs.writeFileSync(launcherCfg, `savefile_directory = "${playerSaves}"\n`);
        expect(runShim(['--appendconfig', launcherCfg, '-L', 'dolphin_libretro.so']).status).toBe(
            0,
        );
        expect(fs.existsSync(path.join(root, 'saves/ngc/User/GC/MemoryCardA.raw'))).toBe(true);
    });

    it('knows a RetroArch that started through the profile from one that went round it', () => {
        const runCfg = path.join(root, 'run.cfg');
        expect(startedThroughProfile(['--appendconfig', `a.cfg|${runCfg}`, 'g.iso'], root)).toBe(
            true,
        );
        expect(startedThroughProfile(['--appendconfig', 'a.cfg|b.cfg', 'g.iso'], root)).toBe(false);
        expect(startedThroughProfile(['--appendconfig', `${runCfg}|b.cfg`], root)).toBe(false);
        expect(startedThroughProfile(['g.iso'], root)).toBe(false);
    });

    it('turns on the network pad and never saves the config on exit', () => {
        expect(HEADLESS_CFG).toContain('network_remote_base_port = "55400"');
        expect(HEADLESS_CFG).toContain('network_cmd_port = "55355"');
        expect(HEADLESS_CFG).toContain('history_list_enable = "false"');
        expect(HEADLESS_CFG).toContain('network_remote_enable = "true"');
        expect(HEADLESS_CFG).toContain('network_remote_enable_user_p1 = "true"');
        expect(HEADLESS_CFG).toContain('config_save_on_exit = "false"');
    });

    it('draws no screenshot notice or flash over the game in the next shot', () => {
        expect(HEADLESS_CFG).toContain('notification_show_screenshot = "false"');
        expect(HEADLESS_CFG).toContain('notification_show_screenshot_flash = "2"');
    });

    it("keeps a run's saves in its copy: the next run doesn't copy the player's again", () => {
        expect(runShim(['--appendconfig', launcherCfg, '-L', 'dolphin_libretro.so']).status).toBe(
            0,
        );
        const card = path.join(root, 'saves/ngc/User/GC/MemoryCardA.raw');
        fs.writeFileSync(card, 'written headless');
        expect(runShim(['--appendconfig', launcherCfg, '-L', 'dolphin_libretro.so']).status).toBe(
            0,
        );
        expect(fs.readFileSync(card, 'utf8')).toBe('written headless');
        expect(fs.readFileSync(path.join(playerSaves, 'User/GC/MemoryCardA.raw'), 'utf8')).toBe(
            'player card',
        );
    });

    it("refuses to start RetroArch when it can't tell which core runs", () => {
        const r = runShim(['--appendconfig', launcherCfg, 'game.iso']);
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/no core/);
        expect(fs.existsSync(path.join(dir, 'args'))).toBe(false);
    });

    it("refuses to start RetroArch when it can't tell where saves go", () => {
        const noAppend = runShim(['-L', 'dolphin_libretro.so', 'game.iso']);
        expect(noAppend.status).toBe(1);
        expect(noAppend.stderr).toMatch(/no --appendconfig/);
        fs.writeFileSync(launcherCfg, 'network_cmd_enable = "true"\n');
        const noSaves = runShim(['--appendconfig', launcherCfg, '-L', 'dolphin_libretro.so']);
        expect(noSaves.status).toBe(1);
        expect(noSaves.stderr).toMatch(/no savefile_directory/);
        expect(fs.existsSync(path.join(dir, 'args'))).toBe(false);
    });

    it("refuses a profile inside the player's RetroArch settings", () => {
        expect(() =>
            ensureRetroarchProfile(path.join(playerConfig, 'headless'), playerConfig, real),
        ).toThrow(/overlaps the player's/);
        expect(fs.readdirSync(playerConfig)).toEqual(['retroarch.cfg']);
    });

    it('finds the real RetroArch past its own shim on PATH', () => {
        const shimDir = ensureRetroarchProfile(root, playerConfig, real);
        expect(findRetroarch(`${shimDir}:${path.dirname(real)}:/nowhere`, shimDir)).toBe(real);
        expect(findRetroarch(shimDir, shimDir)).toBeUndefined();
    });

    describe("Flycast's VMUs, which it keeps in the system folder", () => {
        let playerSystem: string;
        let systemLink: string;
        beforeEach(() => {
            /* ChimeraOS points a link in /tmp at the platform's content folder, and names the
             * link as the system folder */
            playerSystem = path.join(dir, 'chimera/content/dreamcast');
            fs.mkdirSync(path.join(playerSystem, 'dc'), { recursive: true });
            fs.writeFileSync(path.join(playerSystem, 'dc/vmu_save_A1.bin'), 'player vmu');
            systemLink = path.join(dir, 'chimera-retroarch-system-dir');
            fs.symlinkSync(playerSystem, systemLink);
            fs.appendFileSync(launcherCfg, `system_directory = "${systemLink}"\n`);
        });
        const flycast = (core = '/usr/lib/libretro/flycast_libretro.so', flag = '--libretro') =>
            runShim(['--appendconfig', launcherCfg, flag, core, 'game.gdi']);

        it("gives a Flycast run the profile's own system folder, with a copy of dc/", () => {
            const r = flycast();
            expect(r.status, r.stderr).toBe(0);
            const own = path.join(root, 'system/dreamcast');
            expect(fs.readFileSync(path.join(root, 'run.cfg'), 'utf8')).toMatch(
                new RegExp(`\nsystem_directory = "${own}"\n$`),
            );
            expect(fs.readFileSync(path.join(own, 'dc/vmu_save_A1.bin'), 'utf8')).toBe(
                'player vmu',
            );
        });

        it("keeps the run's VMU: the next run doesn't copy the player's again", () => {
            expect(flycast('flycast_libretro.so', '-L').status).toBe(0);
            const vmu = path.join(root, 'system/dreamcast/dc/vmu_save_A1.bin');
            fs.writeFileSync(vmu, 'written headless');
            expect(flycast().status).toBe(0);
            expect(fs.readFileSync(vmu, 'utf8')).toBe('written headless');
            expect(fs.readFileSync(path.join(playerSystem, 'dc/vmu_save_A1.bin'), 'utf8')).toBe(
                'player vmu',
            );
        });

        it("leaves another core's system folder as the launcher chose it", () => {
            expect(
                runShim(['--appendconfig', launcherCfg, '-L', 'dolphin_libretro.so']).status,
            ).toBe(0);
            expect(fs.readFileSync(path.join(root, 'run.cfg'), 'utf8')).not.toContain(
                'system_directory',
            );
            expect(fs.existsSync(path.join(root, 'system'))).toBe(false);
        });

        it.each([
            ['--libretro=/usr/lib/libretro/flycast_libretro.so'],
            ['-L/usr/lib/libretro/flycast_libretro.so'],
            ['-L', '/usr/lib/libretro/flycast2021_libretro.so'],
        ])('knows Flycast named as %s', (...core) => {
            const r = runShim(['--appendconfig', launcherCfg, ...core, 'game.gdi']);
            expect(r.status, r.stderr).toBe(0);
            expect(fs.readFileSync(path.join(root, 'run.cfg'), 'utf8')).toContain(
                `system_directory = "${path.join(root, 'system/dreamcast')}"`,
            );
        });

        /* a link in the copy would have Flycast write through it, into the player's VMU */
        it.each([
            ['VMU', 'dc/vmu_save_A1.bin'],
            ['dc folder', 'dc'],
        ])('refuses a link for the player’s %s, copying nothing', (_, rel) => {
            const real = path.join(dir, 'elsewhere');
            fs.renameSync(path.join(playerSystem, rel), real);
            fs.symlinkSync(real, path.join(playerSystem, rel));
            const r = flycast();
            expect(r.status).toBe(1);
            expect(r.stderr).toMatch(/holds a link/);
            expect(fs.existsSync(path.join(root, 'system/dreamcast/dc'))).toBe(false);
            expect(fs.readdirSync(path.join(root, 'system/dreamcast'))).toEqual([]);
            expect(fs.existsSync(path.join(dir, 'args'))).toBe(false);
        });

        it("refuses to start Flycast when it can't tell where the VMUs are", () => {
            fs.writeFileSync(launcherCfg, `savefile_directory = ${playerSaves}\n`);
            const r = flycast();
            expect(r.status).toBe(1);
            expect(r.stderr).toMatch(/no system_directory holding dc\//);
            expect(fs.existsSync(path.join(dir, 'args'))).toBe(false);
        });
    });
});
