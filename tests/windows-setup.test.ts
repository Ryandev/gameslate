import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/*
 * The tester's Windows setup, launcher and README (docs/specs/windows.md, WINDOWS-13..20). The
 * script's text is checked everywhere; its functions and a -WhatIf dry run run in Windows
 * PowerShell only when asked (GAMESLATE_WINDOWS_LIVE=1, on a machine with powershell.exe, as
 * WSL has), never adding a firewall rule.
 */

const DIR = path.resolve(import.meta.dirname, '..', 'deploy', 'windows');
const SETUP = fs.readFileSync(path.join(DIR, 'Setup-GameSlate.ps1'), 'utf8');
const LAUNCHER = fs.readFileSync(path.join(DIR, 'GameSlate.cmd'), 'utf8');
const README = fs.readFileSync(path.join(DIR, 'README-tester.txt'), 'utf8');

/* one function's body in the script, to its closing brace at the start of a line */
function fn(name: string): string {
    const start = SETUP.indexOf(`function ${name}`);
    if (start < 0) throw new Error(`no function ${name}`);
    const end = SETUP.indexOf('\n}\n', start);
    return SETUP.slice(start, end);
}

/* the New-NetFirewallRule command naming `rule`, its continued lines joined */
function ruleCommand(rule: string): string {
    const joined = SETUP.replace(/\s*`\r?\n\s*/g, ' ');
    const line = joined
        .split('\n')
        .find(l => l.includes('New-NetFirewallRule') && l.includes(rule));
    if (!line) throw new Error(`no rule ${rule}`);
    return line;
}

describe('the setup script, as written', () => {
    it('WINDOWS-14: every change waits for a yes (Approve), and only firewall steps run elevated', () => {
        for (const step of [
            'Step-BlockRetroArch',
            'Step-RetroArchCfg',
            'Step-Phone',
            'Step-Disc',
            'Undo-Cfg',
            'Undo-Block',
            'Undo-Phone',
            'Undo-Disc',
        ]) {
            const body = fn(step);
            const approve = body.indexOf('Approve ');
            const change = body.search(
                /Start-Elevated '|WriteAllText\(|SetEnvironmentVariable\('GAMESLATE_NETCMD_DISC', \$(path|null)|Copy-Item/,
            );
            expect(change, step).toBeGreaterThan(0);
            expect(approve, step).toBeGreaterThan(0);
            expect(approve, step).toBeLessThan(change);
        }
        /* -WhatIf: Approve says what would happen and answers no */
        expect(fn('Approve')).toMatch(
            /if \(\$WhatIfPreference\) \{\s*\[void\]\$PSCmdlet\.ShouldProcess[^}]*return \$false/,
        );
        expect(SETUP).toMatch(/SupportsShouldProcess = \$true/);
        /* elevated: a step's name and a path, each its own argument, never a command string */
        expect(fn('Start-Elevated')).toMatch(/-Verb RunAs -ArgumentList \$arguments/);
        expect(fn('Start-Elevated')).not.toMatch(/-Command/);
        expect(SETUP.match(/New-NetFirewallRule|Remove-NetFirewallRule/g)?.length).toBe(
            fn('Invoke-ElevatedStep').match(/New-NetFirewallRule|Remove-NetFirewallRule/g)?.length,
        );
    });

    it('WINDOWS-15: blocks UDP 55355 on every profile, and RetroArch’s program; lists earlier allow rules', () => {
        expect(ruleCommand('$BlockPortRule')).toMatch(
            /-Direction Inbound -Protocol UDP -LocalPort \$CommandPort -Action Block -Profile Any/,
        );
        expect(SETUP).toMatch(/\$CommandPort = 55355/);
        expect(ruleCommand('$BlockProgramRule')).toMatch(
            /-Direction Inbound -Protocol UDP -Program \$RetroArchExe -Action Block -Profile Any/,
        );
        const step = fn('Step-BlockRetroArch');
        expect(step.indexOf("Get-RulesReaching 'Allow' '*retroarch*'")).toBeLessThan(
            step.indexOf('Approve'),
        );
        expect(step).toMatch(/block rule wins/);
    });

    it('WINDOWS-16: the port is turned on only behind the block rule with the firewall on, RetroArch closed, after a backup', () => {
        const step = fn('Step-RetroArchCfg');
        const order = [
            'Test-BlockRuleThere',
            'Test-FirewallOnEverywhere',
            'Approve',
            'Get-RetroArchProcesses',
            'Save-State',
            'Copy-Item',
            'Set-CfgValue',
            'WriteAllText',
        ].map(s => step.indexOf(s));
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        /* checked again just before writing */
        expect(step.lastIndexOf('Get-RetroArchProcesses')).toBeGreaterThan(
            step.indexOf('Set-CfgValue'),
        );
        /* recorded once: only when there's no record for this file */
        expect(step).toMatch(/if \(\$null -eq \$state -or \$state\.cfg -ne \$cfg\)/);
        expect(SETUP).toMatch(/New-Object System\.Text\.UTF8Encoding \$false/);
        expect(SETUP).toMatch(/network_cmd_bind_address = '127\.0\.0\.1'/);
        expect(step).toMatch(/does nothing on RetroArch 1\.22/);
    });

    it('WINDOWS-17: phone access on Private networks from the local subnet, for this node.exe only; Public blocked', () => {
        expect(ruleCommand('$PhoneAllowRule')).toMatch(
            /-Protocol TCP -LocalPort \$GameSlatePort -Program \$NodeExe -RemoteAddress LocalSubnet -Action Allow -Profile Private\b/,
        );
        expect(ruleCommand('$PhoneBlockRule')).toMatch(
            /-Program \$NodeExe -Action Block -Profile Public, Domain/,
        );
        expect(SETUP).toMatch(/\$NodeExe = Join-Path \$PSScriptRoot 'node\\node\.exe'/);
        const add = fn('Invoke-ElevatedStep');
        /* run again: its own rules replaced by name, never a second copy */
        expect(add.indexOf('Remove-NetFirewallRule -Name $PhoneAllowRule')).toBeLessThan(
            add.indexOf('New-NetFirewallRule -Name $PhoneAllowRule'),
        );
        expect(add.indexOf('Remove-NetFirewallRule -Name $BlockPortRule')).toBeLessThan(
            add.indexOf('New-NetFirewallRule -Name $BlockPortRule'),
        );
        const step = fn('Step-Phone');
        expect(step).toMatch(/Get-RulesReaching 'Allow' \$NodeExe 0/);
        expect(step).toMatch(/Get-RulesReaching 'Block' \$NodeExe 0/);
        expect(step).toMatch(/NetworkCategory -eq 'Public'/);
    });

    it("WINDOWS-18: the disc picked is set for the player's own account", () => {
        expect(fn('Step-Disc')).toMatch(
            /SetEnvironmentVariable\('GAMESLATE_NETCMD_DISC', \$path, 'User'\)/,
        );
    });

    it('WINDOWS-19: undo puts the settings back first, and the block rule comes off only once the port is off', () => {
        const main = SETUP.slice(SETUP.indexOf('if ($Undo) {'));
        const order = ['Undo-Cfg', 'Undo-Block', 'Undo-Phone', 'Undo-Disc'].map(s =>
            main.indexOf(s),
        );
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        const block = fn('Undo-Block');
        expect(block.indexOf("'network_cmd_enable') -eq 'true'")).toBeLessThan(
            block.indexOf('Approve'),
        );
        expect(fn('Undo-Cfg')).toMatch(/Set-CfgValue \$text \$k \$state\.before\.\$k/);
        expect(fn('Undo-Disc')).toMatch(
            /SetEnvironmentVariable\('GAMESLATE_NETCMD_DISC', \$null, 'User'\)/,
        );
    });
});

describe('the launcher and the README', () => {
    it("WINDOWS-13: GameSlate.cmd runs the zip's own Node in its window, asks GameSlate to open its page, reads the disc", () => {
        expect(LAUNCHER).toMatch(/^"%HERE%node\\node\.exe" "%HERE%gameslate\.mjs"$/m);
        expect(LAUNCHER).not.toMatch(/^start /im);
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_OPEN_PAGE=1"$/m);
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_WEB_DIR=%HERE%web"$/m);
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_APP_DIR=%HERE:~0,-1%"$/m);
        expect(LAUNCHER).toMatch(/reg query HKCU\\Environment \/v GAMESLATE_NETCMD_DISC/);
    });

    it('WINDOWS-20: the README says what it does, each change and its undo, the disc, no BIOS, unsigned, no updates, logs', () => {
        for (const said of [
            /second screen/,
            /Setup-GameSlate\.ps1 -Undo/,
            /block RetroArch's command port \(UDP 55355\)/,
            /retroarch\.cfg\.gameslate-<date>\.bak/,
            /port 4310/,
            /GAMESLATE_NETCMD_DISC/,
            /Your own dump of Castlevania: Symphony of the Night/,
            /PCSX-ReARMed needs no BIOS/,
            /isn't signed/,
            /doesn't update itself/,
            /before you first start GameSlate/,
            /user name/,
            /group is "GameSlate"/,
        ])
            expect(README).toMatch(said);
    });
});

/* Windows PowerShell through WSL's interop, from a copy in Windows' own temp folder */
const LIVE = process.env.GAMESLATE_WINDOWS_LIVE === '1';

function windowsTemp(): { linux: string; windows: string } {
    const windows = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', '[IO.Path]::GetTempPath()'],
        {
            encoding: 'utf8',
        },
    ).trim();
    const linux = execFileSync('wslpath', ['-u', windows], { encoding: 'utf8' }).trim();
    return { linux, windows };
}

function powershell(args: string[], cwd: string): string {
    return execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args],
        {
            encoding: 'utf8',
            cwd,
            input: '',
            timeout: 500_000,
        },
    ).replace(/\r\n/g, '\n');
}

describe.runIf(LIVE)('the setup script in Windows PowerShell (GAMESLATE_WINDOWS_LIVE=1)', () => {
    const temp = LIVE ? windowsTemp() : { linux: '', windows: '' };
    const run = `gameslate-wintester-${process.pid}`;
    const linuxDir = path.join(temp.linux, run);
    const winDir = `${temp.windows}${run}`;
    if (LIVE) {
        fs.mkdirSync(linuxDir, { recursive: true });
        fs.copyFileSync(
            path.join(DIR, 'Setup-GameSlate.ps1'),
            path.join(linuxDir, 'Setup-GameSlate.ps1'),
        );
    }
    const script = `${winDir}\\Setup-GameSlate.ps1`;
    afterAll(() => fs.rmSync(linuxDir, { recursive: true, force: true }));
    const call = (expr: string) =>
        powershell(['-Command', `. '${script}' -FunctionsOnly; ${expr}`], linuxDir);

    it(
        'WINDOWS-16: sets each key once, keeping every other line and the line endings',
        { timeout: 60_000 },
        () => {
            const cfg =
                'a = "1"\r\nnetwork_cmd_enable = "false"\r\nb = "2"\r\nnetwork_cmd_enable = "false"\r\n';
            fs.writeFileSync(path.join(linuxDir, 'in.cfg'), cfg);
            const out = call(
                `$t = [IO.File]::ReadAllText('${winDir}\\in.cfg'); ` +
                    `$t = Set-CfgValue $t 'network_cmd_enable' 'true'; $t = Set-CfgValue $t 'network_cmd_port' '55355'; ` +
                    `[IO.File]::WriteAllText('${winDir}\\out.cfg', $t, (New-Object Text.UTF8Encoding $false)); ` +
                    `Get-CfgValue $t 'network_cmd_enable'; Get-CfgValue $t 'nope'`,
            );
            expect(out.trim()).toBe('true');
            expect(fs.readFileSync(path.join(linuxDir, 'out.cfg'), 'utf8')).toBe(
                'a = "1"\r\nnetwork_cmd_enable = "true"\r\nb = "2"\r\nnetwork_cmd_port = "55355"\r\n',
            );
        },
    );

    it('WINDOWS-19: a key that was not there is removed again', { timeout: 60_000 }, () => {
        const out = call(
            `$t = Set-CfgValue "a = ""1""\`n" 'network_cmd_port' '55355'; $t = Set-CfgValue $t 'network_cmd_port' $null; '[' + $t + ']'`,
        );
        expect(out.trim()).toBe('[a = "1"\n]');
    });

    it(
        'WINDOWS-15, WINDOWS-17: an allow rule reaches RetroArch by its program or its port',
        { timeout: 60_000 },
        () => {
            const out = call(
                [
                    "Test-RuleReaches 'UDP' 'Any' 'C:\\RetroArch-Win64\\retroarch.exe' '' 55355 '*retroarch*'",
                    "Test-RuleReaches 'UDP' '55355' 'Any' '' 55355 '*retroarch*'",
                    "Test-RuleReaches 'Any' 'Any' 'Any' '' 55355 '*retroarch*'",
                    "Test-RuleReaches 'TCP' 'Any' 'C:\\RetroArch-Win64\\retroarch.exe' '' 55355 '*retroarch*'",
                    /* another program's rule, or a Store app's, on every port: not RetroArch's */
                    "Test-RuleReaches 'Any' 'Any' 'C:\\Firefox\\firefox.exe' '' 55355 '*retroarch*'",
                    "Test-RuleReaches 'Any' 'Any' 'Any' 'S-1-15-2-1' 55355 '*retroarch*'",
                    "Test-RuleReaches 'TCP' '4310' 'C:\\G\\node\\node.exe' '' 0 'C:\\G\\node\\node.exe'",
                    "Test-RuleReaches 'Any' 'Any' 'Any' '' 0 'C:\\G\\node\\node.exe'",
                ].join('; '),
            );
            expect(out.trim().split('\n')).toEqual([
                'True',
                'True',
                'True',
                'False',
                'False',
                'False',
                'True',
                'False',
            ]);
        },
    );

    it(
        'WINDOWS-14: a -WhatIf run says what it would do and changes nothing',
        { timeout: 600_000 },
        () => {
            const cfg = 'network_cmd_enable = "false"\n';
            fs.writeFileSync(path.join(linuxDir, 'retroarch.cfg'), cfg);
            fs.writeFileSync(path.join(linuxDir, 'disc.cue'), 'FILE "disc.bin" BINARY\n');
            const before = execFileSync('powershell.exe', [
                '-NoProfile',
                '-Command',
                "[Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')",
            ]).toString();
            const out = powershell(
                [
                    '-File',
                    script,
                    '-WhatIf',
                    '-RetroArchCfg',
                    `${winDir}\\retroarch.cfg`,
                    '-Disc',
                    `${winDir}\\disc.cue`,
                ],
                linuxDir,
            );
            expect(out).toMatch(
                /What if: Performing the operation "block inbound UDP 55355" on target "Windows Firewall"/,
            );
            expect(out).toMatch(/What if: .*set network_cmd_enable/);
            expect(out).toMatch(/What if: .*allow inbound TCP 4310/);
            expect(out).toMatch(/What if: .*GAMESLATE_NETCMD_DISC/);
            expect(fs.readFileSync(path.join(linuxDir, 'retroarch.cfg'), 'utf8')).toBe(cfg);
            expect(fs.readdirSync(linuxDir).filter(f => f.includes('.bak'))).toEqual([]);
            const after = execFileSync('powershell.exe', [
                '-NoProfile',
                '-Command',
                "[Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')",
            ]).toString();
            expect(after).toBe(before);
        },
    );
});
