import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PSX_CORE_OPTIONS, psxRetroArchConfig, runPsxAttract } from './psx-retroarch.js';

describe("RetroArch's config for a PlayStation run (golden)", () => {
    it('keeps the core rate by its frame limiter and touches nothing of the player', () => {
        expect(psxRetroArchConfig('/w', 55412)).toBe(
            [
                'network_cmd_enable = "true"',
                'network_cmd_port = "55412"',
                'network_remote_enable = "false"',
                'savefile_directory = "/w/saves"',
                'savestate_directory = "/w/states"',
                'screenshot_directory = "/w/shots"',
                'system_directory = "/w/system"',
                'core_options_path = "/w/core-options.cfg"',
                'global_core_options = "true"',
                'game_specific_options = "false"',
                'savestate_auto_load = "false"',
                'savestate_auto_save = "false"',
                'rewind_enable = "false"',
                'run_ahead_enabled = "false"',
                'audio_driver = "null"',
                'video_vsync = "false"',
                'vrr_runloop_enable = "true"',
                'pause_nonactive = "false"',
                'video_fullscreen = "false"',
                'config_save_on_exit = "false"',
                'auto_screenshot_filename = "false"',
                'video_gpu_screenshot = "false"',
                'notification_show_screenshot = "false"',
                'history_list_enable = "false"',
                '',
            ].join('\n'),
        );
        expect(PSX_CORE_OPTIONS).toBe('pcsx_rearmed_bios = "HLE"\n');
    });
});

describe('runPsxAttract refuses before it launches anything', () => {
    const log = () => {};
    const flags = (core: string) =>
        new Map([
            ['every', '600'],
            ['retroarch', '/nonexistent/retroarch'],
            ['core', core],
        ]);

    it('a core that needs a BIOS file', async () => {
        await expect(
            runPsxAttract({
                disc: 'game.cue',
                length: '1200',
                flags: flags('/cores/swanstation_libretro.so'),
                log,
            }),
        ).rejects.toThrow(/only pcsx_rearmed boots a disc without a BIOS file/);
    });

    it("a file that isn't a PlayStation disc", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-psx-ra-'));
        try {
            const notADisc = path.join(dir, 'notes.txt');
            fs.writeFileSync(notADisc, 'hello');
            await expect(
                runPsxAttract({
                    disc: notADisc,
                    length: '1200',
                    flags: flags('/cores/pcsx_rearmed_libretro.so'),
                    log,
                }),
            ).rejects.toThrow(/isn't a PlayStation disc/);
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });
});
