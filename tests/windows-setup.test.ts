import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPEN_EXIT } from '../packages/daemon/src/running-copy.js';
import { RESTART_TO_UPDATE } from '../packages/daemon/src/updates/tester-updater.js';
import { crlf } from '../tools/package-windows-tester.mjs';

/*
 * The tester's Windows setup, launcher and README (docs/specs/windows.md, WINDOWS-13..23). The
 * script's text is checked everywhere; its functions and a -WhatIf dry run run in Windows
 * PowerShell only when asked (GAMESLATE_WINDOWS_LIVE=1, on Windows or on WSL, which has
 * powershell.exe; the Windows CI job asks), never adding a firewall rule, never in a real
 * RetroArch's folder.
 */

const DIR = path.resolve(import.meta.dirname, '..', 'deploy', 'windows');
const SETUP = fs.readFileSync(path.join(DIR, 'Setup-GameSlate.ps1'), 'utf8');
const LAUNCHER = fs.readFileSync(path.join(DIR, 'GameSlate.cmd'), 'utf8');
const SETUP_CMD = fs.readFileSync(path.join(DIR, 'Setup-GameSlate.cmd'), 'utf8');
const README = fs.readFileSync(path.join(DIR, 'README-tester.md'), 'utf8');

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
            'New-RetroArchCfg',
            'Undo-Cfg',
            'Undo-Block',
            'Undo-Phone',
            'Undo-Disc',
        ]) {
            const body = fn(step);
            const approve = body.indexOf('Approve ');
            const change = body.search(
                /Start-Elevated '|WriteAllText\(|SetEnvironmentVariable\('GAMESLATE_NETCMD_DISC', \$(path|null)|Copy-Item|Invoke-RetroArchFirstRun /,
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
        /* the build's node.exe sits in app\, the same path across updates (UPDATES-16) */
        expect(SETUP).toMatch(/\$NodeExe = Join-Path \$PSScriptRoot 'app\\node\\node\.exe'/);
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
        expect(step).toMatch(/Get-PublicNetworkNotes/);
    });

    it('WINDOWS-22: a RetroArch with no retroarch.cfg is started once, with a yes, and closed by the process it started', () => {
        const pick = fn('Pick-RetroArchCfg');
        expect(pick.indexOf('New-RetroArchCfg')).toBeGreaterThan(
            pick.indexOf('Find-RetroArchCfgs'),
        );
        const make = fn('New-RetroArchCfg');
        /* never beside a running RetroArch (the player's game) */
        const guard = make.search(
            /if \(\(Get-RetroArchProcesses\)\.Count -gt 0\) \{[^}]*return \$null\s*\}/,
        );
        expect(guard).toBeGreaterThanOrEqual(0);
        expect(guard).toBeLessThan(make.indexOf('Approve'));
        /* another account's retroarch.exe (anyone may make C:\RetroArch) is never started */
        expect(make.indexOf('Test-OwnedByYouOrAdmins')).toBeGreaterThanOrEqual(0);
        expect(make.indexOf('Test-OwnedByYouOrAdmins')).toBeLessThan(make.indexOf('Approve'));
        /* the cfg the first run made is the one step 2 offers */
        expect(pick).toMatch(
            /\$made = New-RetroArchCfg \$folders\s+if \(\$made\) \{ \$found = @\(\$made\) \}/,
        );
        const run = fn('Invoke-RetroArchFirstRun');
        expect(run).toMatch(/\$p = Start-Process -FilePath \$Exe [^\n]*-PassThru/);
        expect(run).toMatch(/\$p\.CloseMainWindow\(\)/);
        expect(run).toMatch(
            /Stop-Process -Id \$p\.Id -Force\s+\[void\]\$p\.WaitForExit\(\$CloseSec \* 1000\)\s+return \$null/,
        );
        /* never by name: that would close the player's own RetroArch too */
        expect(SETUP).not.toMatch(/Stop-Process -Name|Stop-Process[^\n]*retroarch/i);
        expect(pick).toMatch(/Start RetroArch once and close it/);
    });

    it('WINDOWS-23: a Public network is named with how to make it Private, and left as it is', () => {
        const phone = fn('Step-Phone');
        expect(phone).toMatch(/@\(Get-NetConnectionProfile -ErrorAction Stop\)/);
        expect(phone).toMatch(/Get-PublicNetworkNotes \$profiles/);
        /* a read that failed or found no network says it can't tell, never nothing */
        expect(phone).toMatch(/if \(\$profiles\.Count -eq 0\) \{\s+Say " {2}Windows didn't say/);
        expect(fn('Get-PublicNetworkNotes')).toMatch(
            /Settings > Network & internet > \$kind > '\$\(\$n\.Name\)' > Network profile type: Private/,
        );
        expect(SETUP).not.toMatch(/Set-NetConnectionProfile|NetworkCategory\s*=/);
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
    it("WINDOWS-13, TRAY-07: GameSlate.cmd runs the zip's own Node, asks GameSlate to open its page on its first start, reads the disc", () => {
        expect(LAUNCHER).toMatch(/^"%HERE%app\\node\\node\.exe" "%HERE%app\\gameslate\.mjs"$/m);
        expect(LAUNCHER).toMatch(
            /^if not defined GAMESLATE_OPEN_PAGE set "GAMESLATE_OPEN_PAGE=first-run"$/m,
        );
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_WEB_DIR=%HERE%app\\web"$/m);
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_APP_DIR=%HERE:~0,-1%"$/m);
        expect(LAUNCHER).toMatch(/reg query HKCU\\Environment \/v GAMESLATE_NETCMD_DISC/);
    });

    it('TRAY-01: double-clicked, GameSlate.cmd starts itself again in a console host with no window, and returns', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const start = lines.findIndex(l => /^start /i.test(l));
        expect(lines[start]).toBe(
            'start "" "%SystemRoot%\\System32\\conhost.exe" --headless "%SystemRoot%\\System32\\cmd.exe" /d /c ""%~f0" --hidden"',
        );
        /* a refused start is said in the window, which then waits for a key */
        expect(lines.slice(start + 1, start + 3)).toEqual([
            'if errorlevel 1 goto nohidden',
            'exit /b 0',
        ]);
        const said = lines.indexOf(':nohidden');
        expect(lines.slice(said + 1, said + 5).join('\n')).toMatch(
            /^echo Windows wouldn't start GameSlate without a window[\s\S]*\npause\nexit \/b 1$/,
        );
        expect(lines.indexOf('if "%~1"=="--hidden" goto hidden')).toBeLessThan(start);
        /* no app folder (an update put in place half way): said in the window, before any start */
        expect(lines.indexOf('if not exist "%HERE%app\\gameslate.mjs" goto noapp')).toBeLessThan(
            start,
        );
        const noapp = lines.indexOf(':noapp');
        expect(lines.slice(noapp + 1, noapp + 5).join('\n')).toMatch(
            /^echo GameSlate's app folder is missing[\s\S]*rename update\\previous to app[\s\S]*\npause\nexit \/b 1$/,
        );
        /* the one start: the hidden copy never starts another */
        expect(lines.filter(l => /^start /i.test(l))).toHaveLength(1);
    });

    it('TRAY-14: before it starts GameSlate, GameSlate.cmd opens one already running, and stops in its window when another program holds the port', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const start = lines.findIndex(l => /^start /i.test(l));
        const open = lines.indexOf('"%HERE%app\\node\\node.exe" "%HERE%app\\gameslate.mjs" open');
        expect(open).toBeGreaterThan(
            lines.indexOf('if not exist "%HERE%app\\gameslate.mjs" goto noapp'),
        );
        /* the log `open` writes is in the folder it's told */
        expect(lines.indexOf('set "GAMESLATE_APP_DIR=%HERE:~0,-1%"')).toBeLessThan(open);
        expect(lines.slice(open + 1, open + 7)).toEqual([
            'set "OPEN=%ERRORLEVEL%"',
            `if "%OPEN%"=="${OPEN_EXIT.opened}" exit /b 0`,
            `if "%OPEN%"=="${OPEN_EXIT.other}" goto portheld`,
            `if "%OPEN%"=="${OPEN_EXIT.unanswered}" goto portheld`,
            `if not "%OPEN%"=="${OPEN_EXIT.nothing}" goto nocheck`,
            lines[start],
        ]);
        /* an opened GameSlate's exit is no restart */
        expect(OPEN_EXIT.opened).not.toBe(RESTART_TO_UPDATE);
        /* `open` said what holds the port; the window waits for a key */
        const held = lines.indexOf(':portheld');
        expect(lines.slice(held + 1, held + 4)).toEqual([
            'rem `open` said what it found on the port',
            'pause',
            'exit /b 1',
        ]);
        const failed = lines.indexOf(':nocheck');
        expect(lines.slice(failed + 1, failed + 5).join('\n')).toMatch(
            /^echo GameSlate couldn't check whether it's already running, or open it \(exit code %OPEN%\)[\s\S]*\npause\nexit \/b 1$/,
        );
        expect(README).toMatch(
            /Double-clicking GameSlate\.cmd again while GameSlate runs opens it in your browser/,
        );
    });

    it('TRAY-11: the hidden copy writes everything to GameSlate.log, keeping the start before, and never waits on a key', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const hidden = lines.indexOf(':hidden');
        expect(lines.slice(hidden + 1, hidden + 5)).toEqual([
            'set "KEPT=yes"',
            'if exist "%HERE%GameSlate.log" move /y "%HERE%GameSlate.log" "%HERE%GameSlate.previous.log" >nul 2>nul || set "KEPT=no"',
            'call :run >> "%HERE%GameSlate.log" 2>&1',
            'exit /b %ERRORLEVEL%',
        ]);
        /* a log that couldn't be kept is said in the new one */
        expect(lines).toContain(
            'if "%KEPT%"=="no" echo The last start\'s log couldn\'t be kept as GameSlate.previous.log: this log goes on from it.',
        );
        /* a pause with no window would wait for ever: only the visible copy may say "press a key" */
        const pauses = lines.flatMap((l, i) => (/^\s*pause\b/i.test(l) ? [i] : []));
        expect(pauses.every(i => i < hidden)).toBe(true);
    });

    it("TRAY-12, TRAY-14: CI starts the zip's GameSlate.cmd on Windows, reads the tray's menu back, chooses Restart in it, posts Restart and Quit to its window, double-clicks it again while it runs and on a held port, and exits a Node with the tray up", () => {
        const ci = fs.readFileSync(path.join(DIR, '../../.github/workflows/ci.yml'), 'utf8');
        const job = ci.slice(ci.indexOf('\n  windows:\n'), ci.indexOf('\n  windows-launcher:\n'));
        expect(job).toMatch(
            /node tools\/windows-tray-check\.mjs --koffi "\$\(cygpath -w "\$dir\/app\/koffi\.node"\)" \\\n\s+--port auto --start "\$\(cygpath -w "\$dir"\)" --home "\$\(cygpath -w "\$home"\)" \\\n\s+--status 'Waiting for a game' menu menu-at-icon menu-restart restart second quit held exit\n/,
        );
        expect(job.indexOf('windows-tray-check')).toBeGreaterThan(
            job.indexOf('yarn package:windows'),
        );
    });

    it('WINDOWS-21: Setup-GameSlate.cmd runs the setup past PowerShell\u2019s policy for unsigned scripts, for that run only', () => {
        expect(SETUP_CMD).toMatch(
            /^powershell\.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-GameSlate\.ps1" %\*$/m,
        );
        /* a failure stays on screen */
        expect(SETUP_CMD).toMatch(/^if errorlevel 1 \($/m);
        expect(README).toMatch(/Double-click Setup-GameSlate\.cmd/);
        expect(README).toMatch(/The\s+publisher could not be verified": choose Run/);
        expect(README).toMatch(/signed scripts turned off for that one run/);
        expect(README).not.toMatch(/Run with PowerShell"\. It asks/);
    });

    it('WINDOWS-22, WINDOWS-23: the README covers a RetroArch never started and a Public network', () => {
        expect(README).toMatch(/offers to start it once and close it/);
        expect(README).toMatch(
            /Settings > Network & internet > Wi-Fi \(or\s+Ethernet\) > your network > Network profile type: Private/,
        );
    });

    it('WINDOWS-20: the README says what it does, each change and its undo, the disc, no BIOS, unsigned, updates off until turned on, logs', () => {
        for (const said of [
            /second screen/,
            /Setup-GameSlate\.cmd -Undo/,
            /block RetroArch's command port \(UDP 55355\)/,
            /retroarch\.cfg\.gameslate-<date>\.bak/,
            /port 4310/,
            /GAMESLATE_NETCMD_DISC/,
            /Your own dump of Castlevania: Symphony of the Night/,
            /PCSX-ReARMed needs no BIOS/,
            /isn't signed/,
            /Updates are off until you turn them on/,
            /tells GitHub this laptop's internet address/,
            /rename app to app-broken and update\\previous to app/,
            /before you first start GameSlate/,
            /user name/,
            /group is "GameSlate"/,
        ])
            expect(README).toMatch(said);
    });
});

describe('the README and the tray', () => {
    it('TRAY-11, TRAY-03: the README says GameSlate lives in the tray, what its menu holds, and to send GameSlate.log', () => {
        for (const said of [
            /It lives in the tray, by the clock/,
            /under the \^ arrow/,
            /The first time, your browser opens GameSlate by itself/,
            /Open GameSlate, Restart GameSlate \(if your phone stops following the game\) and Quit\s+GameSlate/,
            /send GameSlate\.log from GameSlate's folder/,
            /GameSlate\.previous\.log/,
        ])
            expect(README).toMatch(said);
        expect(README).not.toMatch(/close its window/);
    });
});

describe('the launcher swaps in an update', () => {
    it('UPDATES-16: before the start, with no ( ) block around a path, again only on exit code 75; run on Windows by CI', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const at = (line: string) => lines.indexOf(line);
        expect(at('if exist "%HERE%update\\next\\gameslate.mjs" call :swap')).toBeGreaterThan(0);
        expect(at('if exist "%HERE%update\\next\\gameslate.mjs" call :swap')).toBeLessThan(
            at('"%HERE%app\\node\\node.exe" "%HERE%app\\gameslate.mjs"'),
        );
        expect(lines[at('"%HERE%app\\node\\node.exe" "%HERE%app\\gameslate.mjs"') + 1]).toBe(
            'set "CODE=%ERRORLEVEL%"',
        );
        /* the code the daemon exits with to hand over a staged build */
        expect(LAUNCHER.split(/\r?\n/)).toContain(
            `if not "%CODE%"=="${RESTART_TO_UPDATE}" goto stopped`,
        );
        /* a ( ) block would end at the ")" of a folder named "GameSlate-2.4.0 (1)" */
        expect(LAUNCHER).not.toMatch(/\(\s*$/m);
        expect(LAUNCHER).toMatch(/^move "%HERE%app" "%HERE%update\\previous" >nul 2>nul$/m);
        expect(LAUNCHER).toMatch(/^move "%HERE%update\\next" "%HERE%app" >nul 2>nul$/m);
        expect(LAUNCHER).toMatch(/^move "%HERE%update\\previous" "%HERE%app" >nul$/m);
        const ci = fs.readFileSync(path.join(DIR, '../../.github/workflows/ci.yml'), 'utf8');
        expect(ci).toMatch(
            /\n {2}windows-launcher:\n {4}runs-on: windows-latest\n[\s\S]*run: node tools\/check-windows-launcher\.mjs\n/,
        );
    });
});

/* Windows PowerShell, on Windows or through WSL's interop, from a copy in Windows' own temp folder */
const LIVE = process.env.GAMESLATE_WINDOWS_LIVE === '1';
const ON_WINDOWS = process.platform === 'win32';

function windowsTemp(): { linux: string; windows: string } {
    if (ON_WINDOWS) {
        const temp = `${fs.realpathSync.native(os.tmpdir())}\\`;
        return { linux: temp, windows: temp };
    }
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

/*
 * The environment for a Windows program run as on a machine whose execution policy is `policy`:
 * PowerShell takes a process's policy from PSExecutionPolicyPreference, as `-ExecutionPolicy`
 * sets it, and Windows' default (Restricted) is simulated without touching the machine's. WSL
 * passes a variable to Windows only when WSLENV names it.
 */
function policyEnv(policy: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, PSExecutionPolicyPreference: policy };
    if (!ON_WINDOWS)
        env.WSLENV = [process.env.WSLENV, 'PSExecutionPolicyPreference'].filter(Boolean).join(':');
    return env;
}

/* a program's output and exit code, refused or not */
function runWindows(
    file: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
): { out: string; code: number } {
    try {
        const out = execFileSync(file, args, {
            encoding: 'utf8',
            cwd,
            env,
            input: '',
            timeout: 500_000,
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        return { out: out.replace(/\r\n/g, '\n'), code: 0 };
    } catch (e) {
        if (!(e instanceof Error) || !('status' in e) || typeof e.status !== 'number') throw e;
        const out = 'stdout' in e ? String(e.stdout) : '';
        const err = 'stderr' in e ? String(e.stderr) : '';
        return { out: `${out}${err}`.replace(/\r\n/g, '\n'), code: e.status };
    }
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

    /*
     * A RetroArch stand-in: a window that writes retroarch.cfg beside itself when it opens (as
     * RetroArch 1.22.2 does on its first run, measured), unless mode.txt says `nocfg`, and won't
     * close when mode.txt says `stubborn`. It records a clean close in closed.txt.
     */
    const FAKE_RETROARCH = `
using System; using System.IO; using System.Windows.Forms;
public static class FakeRetroArch {
    [STAThread] public static void Main() {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string modeFile = Path.Combine(dir, "mode.txt");
        string mode = File.Exists(modeFile) ? File.ReadAllText(modeFile).Trim() : "";
        Form f = new Form();
        f.Text = "fake retroarch";
        f.Load += (s, e) => { if (mode != "nocfg") File.WriteAllText(Path.Combine(dir, "retroarch.cfg"), "video_driver = \\"gl\\"\\n"); };
        if (mode == "stubborn") f.FormClosing += (s, e) => { e.Cancel = true; };
        f.FormClosed += (s, e) => File.WriteAllText(Path.Combine(dir, "closed.txt"), "closed");
        Application.Run(f);
    }
}`;

    /* a folder holding the stand-in as retroarch.exe, in the given mode */
    function fakeRetroArch(name: string, mode: string): { linux: string; windows: string } {
        const linux = path.join(linuxDir, name);
        fs.mkdirSync(linux, { recursive: true });
        fs.copyFileSync(
            path.join(linuxDir, 'fake', 'retroarch.exe'),
            path.join(linux, 'retroarch.exe'),
        );
        fs.writeFileSync(path.join(linux, 'mode.txt'), mode);
        return { linux, windows: `${winDir}\\${name}` };
    }

    beforeAll(() => {
        const fake = path.join(linuxDir, 'fake');
        fs.mkdirSync(fake, { recursive: true });
        fs.writeFileSync(path.join(fake, 'fake.cs'), FAKE_RETROARCH);
        /* from a file: compiled through -Command, csc's start timed out WSL's interop */
        fs.writeFileSync(
            path.join(fake, 'compile.ps1'),
            `Add-Type -TypeDefinition ([IO.File]::ReadAllText('${winDir}\\fake\\fake.cs')) ` +
                `-ReferencedAssemblies System.Windows.Forms -OutputType WindowsApplication ` +
                `-OutputAssembly '${winDir}\\fake\\retroarch.exe'`,
        );
        powershell(['-File', `${winDir}\\fake\\compile.ps1`], linuxDir);
        if (!fs.existsSync(path.join(fake, 'retroarch.exe')))
            throw new Error('fake RetroArch not built');
    }, 120_000);

    it(
        'WINDOWS-22: finds a RetroArch with no retroarch.cfg beside it, and not one with',
        { timeout: 60_000 },
        () => {
            const fresh = fakeRetroArch('fresh', '');
            const used = fakeRetroArch('used', '');
            fs.writeFileSync(path.join(used.linux, 'retroarch.cfg'), 'a = "1"\n');
            const out = call(
                `$f = Get-RetroArchFolders @('${fresh.windows}', '${used.windows}', '${fresh.windows}'); ` +
                    `'folders ' + $f.Count; Find-RetroArchesWithoutCfg $f; Find-RetroArchCfgs $f`,
            );
            const lines = out.trim().split('\n');
            expect(lines[0]).toMatch(/^folders \d+$/);
            expect(lines.slice(1).filter(l => l.includes(run))).toEqual([
                `${fresh.windows}\\retroarch.exe`,
                `${used.windows}\\retroarch.cfg`,
            ]);
        },
    );

    it(
        'WINDOWS-22: a first run writes retroarch.cfg, and the RetroArch it started is closed by its window',
        { timeout: 120_000 },
        () => {
            const ra = fakeRetroArch('first', '');
            const out = call(`Invoke-RetroArchFirstRun '${ra.windows}\\retroarch.exe' 30 10`);
            expect(out.trim()).toBe(`${ra.windows}\\retroarch.cfg`);
            expect(fs.readFileSync(path.join(ra.linux, 'retroarch.cfg'), 'utf8')).toMatch(
                /video_driver/,
            );
            expect(fs.existsSync(path.join(ra.linux, 'closed.txt'))).toBe(true);
        },
    );

    it(
        'WINDOWS-22: one that writes no cfg gives nothing; one that won’t close is stopped by its id',
        { timeout: 120_000 },
        () => {
            const none = fakeRetroArch('nocfg', 'nocfg');
            const stuck = fakeRetroArch('stubborn', 'stubborn');
            const out = call(
                `$a = Invoke-RetroArchFirstRun '${none.windows}\\retroarch.exe' 3 10; '[' + $a + ']'; ` +
                    `$b = Invoke-RetroArchFirstRun '${stuck.windows}\\retroarch.exe' 30 2; '[' + $b + ']'; ` +
                    `@(Get-Process -Name retroarch -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${winDir}\\*' }).Count`,
            );
            /* a stopped one may have been cut off mid-save: its file isn't offered */
            expect(out.trim().split('\n')).toEqual(['[]', '[]', '0']);
            /* stopped, not closed: its close was refused */
            expect(fs.existsSync(path.join(stuck.linux, 'closed.txt'))).toBe(false);
        },
    );

    /* New-RetroArchCfg with the player's answer and RetroArch's state stubbed */
    const newCfg = (folder: string, answer: string, running: string) =>
        call(
            `function Say($t) { Write-Host $t }; function Approve { ${answer} }; ` +
                `function Get-RetroArchProcesses { ${running} }; ` +
                `$r = New-RetroArchCfg @('${folder}'); '[' + $r + ']'`,
        )
            .trim()
            .split('\n');

    it(
        'WINDOWS-22: with a yes, the fresh RetroArch writes its cfg and that cfg is given back; with a no, nothing starts',
        { timeout: 120_000 },
        () => {
            const yes = fakeRetroArch('yes', '');
            expect(newCfg(yes.windows, '$true', '@()').at(-1)).toBe(
                `[${yes.windows}\\retroarch.cfg]`,
            );
            expect(fs.existsSync(path.join(yes.linux, 'closed.txt'))).toBe(true);
            const no = fakeRetroArch('no', '');
            expect(newCfg(no.windows, '$false', '@()').at(-1)).toBe('[]');
            expect(fs.existsSync(path.join(no.linux, 'retroarch.cfg'))).toBe(false);
        },
    );

    it(
        'WINDOWS-22: while a RetroArch is open, nothing is started and the player is told to close it',
        { timeout: 60_000 },
        () => {
            const open = fakeRetroArch('open', '');
            const out = newCfg(open.windows, '$true', "@('running')");
            expect(out.join('\n')).toMatch(/RetroArch is open: close it/);
            expect(out.at(-1)).toBe('[]');
            expect(fs.existsSync(path.join(open.linux, 'retroarch.cfg'))).toBe(false);
        },
    );

    it(
        'WINDOWS-23: names each Public network and how to make it Private; says nothing for Private ones',
        { timeout: 60_000 },
        () => {
            const out = call(
                [
                    "$n = @([pscustomobject]@{ Name = 'Home'; InterfaceAlias = 'Wi-Fi'; NetworkCategory = 'Public' },",
                    "[pscustomobject]@{ Name = 'Cable'; InterfaceAlias = 'Ethernet 2'; NetworkCategory = 'Public' },",
                    "[pscustomobject]@{ Name = 'Work'; InterfaceAlias = 'Wi-Fi'; NetworkCategory = 'Private' });",
                    'Get-PublicNetworkNotes $n; "none: " + (Get-PublicNetworkNotes @($n[2])).Count',
                ].join(' '),
            );
            expect(out.trimEnd().split('\n')).toEqual([
                "  Your network 'Home' is set to Public, so your phone can't reach GameSlate on it.",
                "  If it's your home network, make it Private: Settings > Network & internet > Wi-Fi > 'Home' > Network profile type: Private. This setup doesn't change it for you.",
                "  Your network 'Cable' is set to Public, so your phone can't reach GameSlate on it.",
                "  If it's your home network, make it Private: Settings > Network & internet > Ethernet > 'Cable' > Network profile type: Private. This setup doesn't change it for you.",
                'none: 0',
            ]);
        },
    );

    it(
        'WINDOWS-21, WINDOWS-14: from a downloaded zip (Mark of the Web) under the default policy, Setup-GameSlate.cmd runs the setup, and -WhatIf changes nothing',
        { timeout: 600_000 },
        () => {
            /* unpacked as Explorer does: every file marked from the Internet zone (measured on
             * Windows 11: Explorer's Extract All copies the zip's mark to each file), with
             * Windows' line endings, as the zip has them */
            const marked = path.join(linuxDir, 'marked');
            fs.mkdirSync(marked);
            for (const f of ['Setup-GameSlate.ps1', 'Setup-GameSlate.cmd'])
                fs.writeFileSync(
                    path.join(marked, f),
                    crlf(fs.readFileSync(path.join(DIR, f), 'utf8')),
                );
            powershell(
                [
                    '-Command',
                    `Get-ChildItem -LiteralPath '${winDir}\\marked' | ForEach-Object { ` +
                        `Set-Content -LiteralPath $_.FullName -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3" }`,
                ],
                linuxDir,
            );
            const cfg = 'network_cmd_enable = "false"\n';
            fs.writeFileSync(path.join(linuxDir, 'retroarch.cfg'), cfg);
            fs.writeFileSync(path.join(linuxDir, 'disc.cue'), 'FILE "disc.bin" BINARY\n');
            const discBefore = execFileSync('powershell.exe', [
                '-NoProfile',
                '-Command',
                "[Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')",
            ]).toString();

            /* the script itself is refused, as "Run with PowerShell" would be: the mark holds */
            for (const policy of ['Restricted', 'RemoteSigned']) {
                const refused = runWindows(
                    'powershell.exe',
                    [
                        '-NoProfile',
                        '-NonInteractive',
                        '-File',
                        `${winDir}\\marked\\Setup-GameSlate.ps1`,
                        '-WhatIf',
                    ],
                    linuxDir,
                    policyEnv(policy),
                );
                expect(refused.code, policy).not.toBe(0);
                expect(refused.out, policy).toMatch(/cannot be loaded/);
            }

            const { out, code } = runWindows(
                'cmd.exe',
                [
                    '/d',
                    '/c',
                    `${winDir}\\marked\\Setup-GameSlate.cmd`,
                    '-WhatIf',
                    '-RetroArchCfg',
                    `${winDir}\\retroarch.cfg`,
                    '-Disc',
                    `${winDir}\\disc.cue`,
                ],
                linuxDir,
                policyEnv('Restricted'),
            );
            expect(code, out).toBe(0);
            expect(out).toMatch(
                /What if: Performing the operation "block inbound UDP 55355" on target "Windows Firewall"/,
            );
            expect(out).toMatch(/What if: .*set network_cmd_enable/);
            expect(out).toMatch(/What if: .*allow inbound TCP 4310/);
            expect(out).toMatch(/What if: .*GAMESLATE_NETCMD_DISC/);
            expect(fs.readFileSync(path.join(linuxDir, 'retroarch.cfg'), 'utf8')).toBe(cfg);
            expect(fs.readdirSync(linuxDir).filter(f => f.includes('.bak'))).toEqual([]);
            const discAfter = execFileSync('powershell.exe', [
                '-NoProfile',
                '-Command',
                "[Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')",
            ]).toString();
            expect(discAfter).toBe(discBefore);
        },
    );
});
