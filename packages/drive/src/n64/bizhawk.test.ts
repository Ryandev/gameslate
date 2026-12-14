import { describe, expect, it } from 'vitest';
import {
    parseWatch,
    bizhawkVersionFlag,
    bizhawkVersionFor,
    compareVersions,
    movieOrigin,
    snapshotLua,
    windowsAsset,
    windowsPath,
} from './bizhawk.js';
import { killCommand, powershell, startCommand, windowsArg } from '../common/windows-host.js';

const asset = (name: string) => ({ name, browser_download_url: `https://example.com/${name}` });

describe('replaying a movie in BizHawk', () => {
    it("reads the BizHawk version and core from a movie's header", () => {
        const header = new Map([
            ['emuVersion', 'Version 2.11.1'],
            ['Core', 'Mupen64Plus'],
        ]);
        expect(movieOrigin(header)).toEqual({ version: '2.11.1', core: 'Mupen64Plus' });
        expect(() => movieOrigin(new Map([['Core', 'Ares64']]))).toThrow(/no BizHawk version/);
        expect(() => movieOrigin(new Map([['emuVersion', 'Version 1.8.1']]))).toThrow(
            /names no core/,
        );
    });

    it('replays on the movie’s own version, or on 2.2.1 when that one can’t run the job', () => {
        expect(bizhawkVersionFor('2.9.1')).toBe('2.9.1');
        expect(bizhawkVersionFor('2.2.1')).toBe('2.2.1');
        /* 2.1.1 has --lua but lowercases the ROM path */
        expect(bizhawkVersionFor('2.1.1')).toBe('2.2.1');
        expect(bizhawkVersionFor('1.8.1')).toBe('2.2.1');
        expect(compareVersions('2.10', '2.9.1')).toBeGreaterThan(0);
    });

    it("picks a release's Windows zip", () => {
        const modern = {
            tag_name: '2.11.1',
            assets: [asset('BizHawk-2.11.1-linux-x64.tar.gz'), asset('BizHawk-2.11.1-win-x64.zip')],
        };
        expect(windowsAsset(modern).name).toBe('BizHawk-2.11.1-win-x64.zip');
        const old = {
            tag_name: '1.13.1',
            assets: [asset('BizHawk_mac_1.13.1.dmg'), asset('BizHawk-1.13.1.zip')],
        };
        expect(windowsAsset(old).name).toBe('BizHawk-1.13.1.zip');
        expect(() => windowsAsset({ tag_name: 'x', assets: [asset('a-linux.tar.gz')] })).toThrow(
            /no Windows zip/,
        );
        expect(() => windowsAsset({ tag_name: 'x' })).toThrow();
    });

    it('turns WSL paths into the ones Windows opens', () => {
        expect(windowsPath('/mnt/c/Users/user/AppData/Local/GameSlate', 'Ubuntu')).toBe(
            'C:\\Users\\user\\AppData\\Local\\GameSlate',
        );
        expect(windowsPath("/home/user/ROMS/Yoshi's Story (U) [!].z64", 'Ubuntu')).toBe(
            "\\\\wsl.localhost\\Ubuntu\\home\\user\\ROMS\\Yoshi's Story (U) [!].z64",
        );
        expect(() => windowsPath('roms/x.z64', 'Ubuntu')).toThrow(/isn't absolute/);
    });

    it('passes a ROM name with an apostrophe, brackets and spaces to Windows intact', () => {
        const rom = "\\\\wsl.localhost\\Ubuntu\\roms\\Yoshi's Story (U) [!].z64";
        const command = startCommand(
            'C:\\BizHawk\\EmuHawk.exe',
            ['--movie=C:\\run\\m.bk2', rom],
            'C:\\BizHawk',
        );
        /* PowerShell single quotes: the apostrophe doubled, the spaced path in double quotes */
        expect(command).toContain(
            `'"\\\\wsl.localhost\\Ubuntu\\roms\\Yoshi''s Story (U) [!].z64"'`,
        );
        /* what a naive '…' wrapping would have sent: the string ends at the apostrophe */
        expect(command).not.toContain("'Yoshi's");
        expect(command).toMatch(/^\(Start-Process -FilePath 'C:\\BizHawk\\EmuHawk\.exe' /);
        expect(command).toContain('-WindowStyle Minimized');
    });

    it('quotes arguments with spaces for a Windows command line', () => {
        expect(windowsArg('--movie=C:\\a b\\m.bk2')).toBe('--movie="C:\\a b\\m.bk2"');
        expect(windowsArg('C:\\a b\\rom.z64')).toBe('"C:\\a b\\rom.z64"');
        expect(windowsArg('--chromeless')).toBe('--chromeless');
    });

    it("joins file names with a Linux BizHawk's / (the PC) and Windows' \\ alike", () => {
        expect(snapshotLua('/gs/runs/1', [600])).toContain('local dir = "/gs/runs/1/"');
        expect(snapshotLua('/gs/runs/1/', [600])).toContain('local dir = "/gs/runs/1/"');
        expect(snapshotLua('C:\\out\\', [600])).toContain('local dir = "C:\\\\out\\\\"');
    });

    it('writes a Lua script that snapshots each frame, in order, and says when it is done', () => {
        const lua = snapshotLua('C:\\out', [3000, 1640, 3000]);
        expect(lua).toContain('local dir = "C:\\\\out\\\\"');
        expect(lua).toContain('local targets = { [1640] = true, [3000] = true }');
        expect(lua).toContain('local watching = false');
        expect(lua).toContain('local last = watching and math.huge or 3000');
        expect(lua).toMatch(/memory\.usememorydomain\("RDRAM"\)/);
        expect(lua).toMatch(/for i = 0, 2097151 do/);
        expect(lua).toMatch(
            /if memory\.read_bytes_as_array then dumpBlocks\(f\) else dumpWords\(f\) end/,
        );
        expect(lua).toMatch(/for at = 0, 8388607, 65536 do/);
        expect(lua).toMatch(/savestate\.save\(dir \.\. frame \.\. "\.state"\)/);
        expect(lua).toMatch(/done\.txt/);
        expect(lua).toMatch(/client\.exit\(\)/);
    });

    it('loads a kept state to resume, and stops if it lands on another frame or out of the movie', () => {
        const lua = snapshotLua('C:\\out', [7500], [], {
            resume: { stateFile: 'C:\\out\\resume.state', frame: 5000 },
        });
        expect(lua).toContain('savestate.load("C:\\\\out\\\\resume.state")');
        expect(lua).toContain(
            'if not loaded or emu.framecount() ~= 5000 or movie.mode() ~= "PLAY" then',
        );
        expect(lua).toContain('note("resumed 5000")');
        /* the state loads after the movie starts and before the first frame is played */
        expect(lua.indexOf('savestate.load(')).toBeGreaterThan(lua.indexOf('note("system "'));
        expect(lua.indexOf('savestate.load(')).toBeLessThan(
            lua.indexOf('emu.frameadvance()\n  local n'),
        );
        expect(snapshotLua('C:\\out', [7500])).not.toContain('savestate.load(');
    });

    it('reads a watch, and refuses one outside RDRAM', () => {
        expect(parseWatch('0x8016E0A4:4')).toEqual({ address: 0x8016e0a4, size: 4 });
        expect(parseWatch('0x80157910:2')).toEqual({ address: 0x80157910, size: 2 });
        expect(() => parseWatch('0x80800000:4')).toThrow(/in RDRAM/);
        expect(() => parseWatch('0x8016e0a4:3')).toThrow(/in RDRAM/);
    });

    it('snapshots whenever a watched value changes, and at the end, playing the whole movie', () => {
        const lua = snapshotLua(
            'C:\\out',
            [],
            [
                { address: 0x8016e0a4, size: 4 },
                { address: 0x80157910, size: 2 },
            ],
        );
        expect(lua).toContain('local watching = true');
        expect(lua).toContain('memory.read_u32_be(0x16e0a4), memory.read_u16_be(0x157910)');
        expect(lua).toMatch(/if targets\[n\] or \(watching and now ~= seen\) then dump\(n\) end/);
        expect(lua).toMatch(/if watching then dump\(emu\.framecount\(\)\) end/);
        /* a heartbeat once per frame count, so a run stuck at one frame stops the log growing
         * (bizhawk-run.ts): DK64's 1.12.1 movie on 2.9.1 sat at frame 0 and wrote "frame 0"
         * 1.1 million times, so the log grew and the stall watchdog never fired */
        expect(lua).toMatch(
            /if n ~= beat and n % 300 == 0 then note\("frame " \.\. n\); beat = n end/,
        );
        /* a read that fails is logged, not left to kill the script while BizHawk plays on */
        expect(lua).toContain('local readable, readError = pcall(watched)');
    });

    it("pokes after each frame's snapshot, and once on resuming, stopping the run if a poke fails", () => {
        const lua = snapshotLua('C:\\out', [1300], [], {
            pokes: [{ frame: 1300, type: 'u32', address: 0x801cab40, value: 1234, hold: false }],
        });
        expect(lua).toContain('memory.write_u32_be(0x1cab40, 1234)');
        /* the poke function is defined before its first call, after note() it logs with */
        expect(lua.indexOf('local function poke(n)')).toBeGreaterThan(
            lua.indexOf('local function note('),
        );
        const resumed = lua.indexOf('if not poke(emu.framecount()) then finish() return end');
        expect(resumed).toBeGreaterThan(lua.indexOf('local function poke(n)'));
        expect(resumed).toBeLessThan(lua.indexOf('emu.frameadvance()\n  local n'));
        /* the snapshot of a poke's frame is the game before it */
        expect(lua).toMatch(
            /then dump\(n\) end\n.*\n {2}if not poke\(n\) then finish\(\) return end/,
        );
        expect(snapshotLua('C:\\out', [1300])).toContain('local function poke(n)\n\n  return true');
    });

    it('reads a watched byte with read_u8: BizHawk has no read_u8_be', () => {
        const lua = snapshotLua('C:\\out', [], [{ address: 0x800a4ad0, size: 1 }]);
        expect(lua).toContain('memory.read_u8(0xa4ad0)');
        expect(lua).not.toContain('read_u8_be');
    });

    it('retries a PowerShell call the WSL interop channel dropped, then gives up loud', () => {
        let calls = 0;
        const flaky = (() => {
            calls++;
            if (calls < 3) throw new Error('UtilAcceptVsock: accept4 failed 110');
            return 'True\r\n';
        }) as unknown as Parameters<typeof powershell>[1];
        expect(powershell('1', flaky, 0)).toBe('True');
        expect(calls).toBe(3);
        const broken = (() => {
            throw new Error('accept4 failed 110');
        }) as unknown as Parameters<typeof powershell>[1];
        expect(() => powershell('1', broken, 0)).toThrow(/accept4 failed/);
    });

    it('ends Stop-Process with exit 0 so an already-exited PID does not fail PowerShell', () => {
        expect(killCommand(4242)).toBe(
            'Stop-Process -Id 4242 -Force -ErrorAction SilentlyContinue; exit 0',
        );
    });

    it.each(['2.9.1', '2.10', '1.13.2.0'])('takes --bizhawk %s', v => {
        expect(bizhawkVersionFlag(v)).toBe(v);
    });

    it.each(['2', '2.9.1.0.1', '2.9-rc1', '..\\2.9'])('refuses --bizhawk %j', v => {
        expect(() => bizhawkVersionFlag(v)).toThrow(/isn't a BizHawk version/);
    });
});
