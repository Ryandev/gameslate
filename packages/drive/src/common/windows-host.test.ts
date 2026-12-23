import { describe, expect, it } from 'vitest';
import { startCommand, windowsProcessesNamed } from './windows-host.js';

describe('windowsProcessesNamed', () => {
    it.each([
        ['none running', '', []],
        ['one', '4242', [4242]],
        ['several, one a line', '4242\n17', [4242, 17]],
    ])('reads %s', (_, out, pids) => {
        expect(windowsProcessesNamed('EmuHawk', () => out)).toEqual(pids);
    });

    it('asks for exactly that image name, filtering rather than silencing errors', () => {
        let asked = '';
        windowsProcessesNamed("Emu'Hawk", command => {
            asked = command;
            return '';
        });
        expect(asked).toBe(
            "Get-Process | Where-Object { $_.ProcessName -eq 'Emu''Hawk' } | ForEach-Object { $_.Id }",
        );
        expect(asked).not.toContain('SilentlyContinue');
    });

    it('refuses output that is not PIDs', () => {
        expect(() => windowsProcessesNamed('EmuHawk', () => 'Get-Process : access denied')).toThrow(
            /not a PID/,
        );
    });
});

describe('startCommand', () => {
    const command = startCommand(
        'C:\\BizHawk\\EmuHawk.exe',
        ['--movie=C:\\run\\7\\m.bk2', 'C:\\a b\\r.z64'],
        'C:\\BizHawk',
    );

    /* a minimized Start-Process still came to the front for 0.8 s (2026-12-23) */
    it('starts the program on a desktop of its own, never on the one in use', () => {
        expect(command).toContain(
            "[GameSlateDesktop]::Start('gameslate-drive', 'C:\\BizHawk\\EmuHawk.exe', $line, 'C:\\BizHawk')",
        );
        expect(command).toContain('startup.desktop = "WinSta0\\\\" + desktop');
        expect(command).not.toContain('Start-Process');
    });

    /* Windows removes a desktop nobody holds, and the program holds it only once its window opens */
    it('stays until the program has opened its window', () => {
        expect(command.split('\n').slice(-2)).toEqual([
            'if (-not $program.WaitForInputIdle(60000)) { throw "it opened no window in 60 s" }',
            '$id',
        ]);
    });

    /* powershell() retries a dropped call, which had started a second BizHawk on the same run */
    it('gives back the one already running with these arguments before starting any', () => {
        const [, line = '', turn = '', wait = '', look = '', reuse = ''] = command.split('\n');
        expect(turn).toContain("Mutex($false, 'Local\\gameslate-drive-start')");
        expect(wait).toContain('$turn.WaitOne(');
        expect(line).toBe('$line = \'--movie=C:\\run\\7\\m.bk2 "C:\\a b\\r.z64"\'');
        expect(look).toContain("$_.ExecutablePath -eq 'C:\\BizHawk\\EmuHawk.exe'");
        expect(look).toContain('$_.CommandLine.Contains($line)');
        expect(reuse).toBe('if ($started) { $started.ProcessId; exit 0 }');
        expect(command.indexOf(reuse)).toBeLessThan(command.indexOf('[GameSlateDesktop]::Start('));
    });
});
