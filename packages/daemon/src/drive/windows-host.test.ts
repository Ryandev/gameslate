import { describe, expect, it } from 'vitest';
import { windowsProcessesNamed } from './windows-host.js';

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
