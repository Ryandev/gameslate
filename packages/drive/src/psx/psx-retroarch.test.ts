import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { describe, expect, it, vi } from 'vitest';
import { Bytes } from '@gameslate/sdk';
import { encodePng, type ConsoleMemory } from '@gameslate/sources';
import { PSX_RAM_BYTES } from '@gameslate/sources/consoles/psx';
import {
    commandPortFromLog,
    coreStart,
    isWholePng,
    PSX_CORE_OPTIONS,
    psxReads,
    psxRetroArchConfig,
    refuseTakenPort,
    runPsxAttract,
    signalUnlessGone,
    sha1OfFile,
    spawnErrorOf,
} from './psx-retroarch.js';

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

describe("the console's RAM as the run reads it", () => {
    /* RAM where 0x80000010 holds 20 01: little-endian, the PlayStation's 0x0120 */
    const ram = new Uint8Array(PSX_RAM_BYTES);
    ram.set([0x20, 0x01, 0x02, 0x03], 0x10);
    const memory = {
        byteOrder: 'little',
        read: (address: bigint, n: number) => {
            const at = Number(address - 0x80000000n);
            return at >= 0 && at + n <= ram.length ? new Bytes(ram.slice(at, at + n)) : null;
        },
    } as unknown as ConsoleMemory;

    it('peeks a watched value little-endian', () => {
        const { peek } = psxReads(memory);
        expect(peek({ spec: '0x80000010:2', address: 0x80000010, size: 2 })).toBe(0x0120);
        expect(peek({ spec: '0x80000010:1', address: 0x80000010, size: 1 })).toBe(0x20);
        expect(peek({ spec: '0x80000010:4', address: 0x80000010, size: 4 })).toBe(0x03020120);
    });

    it('reads the whole 2 MB, and says when it cannot', () => {
        expect(psxReads(memory).readRam()).toHaveLength(PSX_RAM_BYTES);
        const gone = { ...memory, read: () => null } as unknown as ConsoleMemory;
        expect(() => psxReads(gone).readRam()).toThrow(/can't read 0x80000000/);
    });
});

describe("the disc's data track", () => {
    it('is hashed whole, past the first chunk', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-sha1-'));
        try {
            const file = path.join(dir, 'track.bin');
            fs.writeFileSync(file, Buffer.alloc(3 * 1024 * 1024 + 5, 0x41));
            /* sha1 of 3 MiB + 5 bytes of "A", as `sha1sum` gives it */
            expect(sha1OfFile(file)).toBe('585156a321d13f09e6912fec042a48803072f84d');
            fs.writeFileSync(file, '');
            expect(sha1OfFile(file)).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });
});

describe('launching RetroArch', () => {
    it("keeps why it didn't start, instead of an unhandled 'error'", async () => {
        const child = spawn('/nonexistent/retroarch', [], { stdio: 'ignore' });
        const error = spawnErrorOf(child);
        await new Promise(resolve => child.once('error', resolve));
        expect(error()?.message).toMatch(/ENOENT/);
    });
});

describe('closing RetroArch', () => {
    const failing = (code: string) => () => {
        throw Object.assign(new Error(code), { code });
    };

    it('takes a process gone already (ESRCH) as closed, and throws anything else', () => {
        expect(signalUnlessGone(-42, 'SIGTERM', () => {})).toBe(true);
        expect(signalUnlessGone(-42, 'SIGTERM', failing('ESRCH'))).toBe(false);
        expect(() => signalUnlessGone(-42, 'SIGTERM', failing('EPERM'))).toThrow('EPERM');
    });
});

describe("RetroArch's screenshot", () => {
    const png = encodePng({ width: 2, height: 2, pixels: new Uint8Array(16).fill(0xff) });

    it('is taken only once written to its IEND chunk', () => {
        expect(isWholePng(png)).toBe(true);
        expect(isWholePng(png.subarray(0, png.length - 1))).toBe(false);
        expect(isWholePng(png.subarray(0, png.length - 12))).toBe(false);
        expect(isWholePng(png.subarray(8))).toBe(false);
        expect(isWholePng(new Uint8Array())).toBe(false);
    });
});

describe("RetroArch's command port", () => {
    it('is ours once its log brings it up on our port', () => {
        const up = '[INFO] [NetCMD] bringing_up_command_interface_at_port 55412.\n';
        expect(commandPortFromLog(up, 55412)).toBe('up');
        expect(commandPortFromLog(up, 55355)).toBeNull();
        expect(commandPortFromLog('[INFO] [Core] Geometry: 320x240\n', 55412)).toBeNull();
        expect(() =>
            commandPortFromLog(`${up}[ERROR] [NetCMD] Failed to bind socket.\n`, 55412),
        ).toThrow(/network commands didn't start: \[ERROR\] \[NetCMD\] Failed to bind socket\./);
    });

    it('is refused before launch when another program holds it', async () => {
        const other = dgram.createSocket('udp4');
        await new Promise<void>(resolve => other.bind(0, resolve));
        const { port } = other.address();
        try {
            await expect(refuseTakenPort(port)).rejects.toThrow(
                `UDP port ${port} is taken (another RetroArch?)`,
            );
        } finally {
            await new Promise<void>(resolve => other.close(() => resolve()));
        }
        await expect(refuseTakenPort(port)).resolves.toBeUndefined();
    });
});

/* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): the run's frame numbers are
 * counted from the core's start on the host's monotonic clock, and its folder is named by the
 * time of day. The two clocks are set far apart here, so a mix-up shows. */
describe("the core's start", () => {
    it('is kept on the monotonic clock, and dated by the wall clock', () => {
        vi.useFakeTimers({ now: 1_765_000_000_000, toFake: ['Date'] });
        const ticks = vi.spyOn(performance, 'now').mockReturnValue(42);
        try {
            const started = coreStart(60);
            expect(started).toEqual({ fps: 60, at: 42, date: new Date(1_765_000_000_000) });
        } finally {
            ticks.mockRestore();
            vi.useRealTimers();
        }
    });
});
