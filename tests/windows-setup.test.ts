import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { OPEN_EXIT } from '../packages/daemon/src/running-copy.js';
import { RESTART_TO_UPDATE } from '../packages/daemon/src/updates/tester-updater.js';
import { crlf } from '../tools/package-windows-tester.mjs';

/*
 * The tester's Windows setup, launcher and README (docs/specs/windows.md, WINDOWS-13..25). The
 * script's text is checked everywhere; its functions and a -WhatIf dry run run in Windows
 * PowerShell only when asked (GAMESLATE_WINDOWS_LIVE=1, on Windows or on WSL, which has
 * powershell.exe; the Windows CI job asks), never adding a firewall rule, never in a real
 * RetroArch's folder.
 */

const DIR = path.resolve(import.meta.dirname, '..', 'deploy', 'windows');
const SETUP = fs.readFileSync(path.join(DIR, 'Setup-GameSlate.ps1'), 'utf8');
const LAUNCHER = fs.readFileSync(path.join(DIR, 'GameSlate.cmd'), 'utf8');
const SETUP_CMD = fs.readFileSync(path.join(DIR, 'Setup-GameSlate.cmd'), 'utf8');
/* its words with each run of spaces and line breaks as one space: wrapping isn't wording */
const README = fs.readFileSync(path.join(DIR, 'README-tester.md'), 'utf8').replace(/\s+/g, ' ');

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
        for (const step of ['Step-Phone', 'Undo-Cfg', 'Undo-Block', 'Undo-Phone', 'Undo-Disc']) {
            const body = fn(step);
            const approve = body.indexOf('Approve ');
            const change = body.search(
                /Start-Elevated '|WriteAllText\(|SetEnvironmentVariable\(\$name, \$null/,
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
        /* elevated: a step's name, its own argument, never a command string */
        expect(fn('Start-Elevated')).toMatch(/-Verb RunAs -ArgumentList \$arguments/);
        expect(fn('Start-Elevated')).not.toMatch(/-Command/);
        expect(SETUP.match(/New-NetFirewallRule|Remove-NetFirewallRule/g)?.length).toBe(
            fn('Invoke-ElevatedStep').match(/New-NetFirewallRule|Remove-NetFirewallRule/g)?.length,
        );
    });

    it('WINDOWS-17, WINDOWS-27: phone access on Private networks from the local subnet, for this GameSlate.exe only; Public blocked', () => {
        expect(ruleCommand('$PhoneAllowRule')).toMatch(
            /-Protocol TCP -LocalPort \$GameSlatePort -Program \$AppExe -RemoteAddress LocalSubnet -Action Allow -Profile Private\b/,
        );
        expect(ruleCommand('$PhoneBlockRule')).toMatch(
            /-Program \$AppExe -Action Block -Profile Public, Domain/,
        );
        /* the build's GameSlate.exe sits in app\, the same path across updates (UPDATES-16) */
        expect(SETUP).toMatch(/\$AppExe = Join-Path \$PSScriptRoot 'app\\GameSlate\.exe'/);
        expect(SETUP).not.toMatch(/node\.exe/);
        const add = fn('Invoke-ElevatedStep');
        /* run again: its own rules replaced by name, never a second copy */
        expect(add.indexOf('Remove-NetFirewallRule -Name $PhoneAllowRule')).toBeLessThan(
            add.indexOf('New-NetFirewallRule -Name $PhoneAllowRule'),
        );
        const step = fn('Step-Phone');
        expect(step).toMatch(/Get-RulesReaching 'Allow' \$AppExe\)/);
        expect(step).toMatch(/Get-RulesReaching 'Block' \$AppExe\)/);
        expect(step).toMatch(/Get-PublicNetworkNotes/);
    });

    it('WINDOWS-25: the setup leaves RetroArch alone: no port turned on, no RetroArch started, no rule for it added', () => {
        /* the only retroarch.cfg values written are the ones recorded before the earlier setup */
        expect(SETUP.match(/Set-CfgValue \$text/g)).toEqual(['Set-CfgValue $text']);
        expect(fn('Undo-Cfg')).toMatch(/Set-CfgValue \$text \$k \$state\.before\.\$k/);
        expect(SETUP).not.toMatch(
            /Copy-Item|Start-Process -FilePath \$Exe|-Protocol UDP|55355|127\.0\.0\.1/,
        );
        /* every rule it adds is the phone's */
        const added = SETUP.match(/New-NetFirewallRule -Name \$\w+/g);
        expect(added).toEqual([
            'New-NetFirewallRule -Name $PhoneAllowRule',
            'New-NetFirewallRule -Name $PhoneBlockRule',
        ]);
        expect(SETUP).not.toMatch(
            /'AddBlock'|RetroArchExe|\$RetroArchCfg|Invoke-RetroArchFirstRun/,
        );
        /* a normal run offers the earlier changes back first; -Undo takes them back too */
        const run = SETUP.slice(SETUP.indexOf('} else {', SETUP.indexOf('if ($Undo) {')));
        expect(run.indexOf('Step-EarlierRetroArch')).toBeLessThan(run.indexOf('Step-Phone'));
        expect(fn('Step-EarlierRetroArch')).toMatch(/Undo-EarlierRetroArch/);
        /* the recorded file is read before Undo-Cfg drops the record, and the rules see it */
        const both = fn('Undo-EarlierRetroArch');
        const order = ['Read-State', 'Undo-Cfg', 'Undo-Block $recorded'].map(x => both.indexOf(x));
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        /* the block rules come off only once no retroarch.cfg has the port on */
        const block = fn('Undo-Block');
        expect(block.indexOf('Find-CfgsWithPortOn $RecordedCfg')).toBeGreaterThan(0);
        expect(block.indexOf('Find-CfgsWithPortOn')).toBeLessThan(block.indexOf('Approve'));
        expect(fn('Find-CfgsWithPortOn')).toMatch(/'network_cmd_enable'\) -eq 'true'/);
        /* RetroArch closed while its settings are written, checked again just before */
        const undo = fn('Undo-Cfg');
        expect(undo.indexOf('Get-RetroArchProcesses')).toBeGreaterThan(undo.indexOf('Approve'));
        expect(undo.lastIndexOf('Get-RetroArchProcesses')).toBeGreaterThan(
            undo.indexOf('Set-CfgValue'),
        );
        expect(undo.lastIndexOf('Get-RetroArchProcesses')).toBeLessThan(
            undo.indexOf('WriteAllText'),
        );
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

    it('DISC-04: the setup no longer asks for the disc; its undo forgets either name, each with a yes', () => {
        expect(SETUP).not.toMatch(/Step-Disc|OpenFileDialog|\$Disc\b/);
        expect(fn('Undo-Disc')).toMatch(/@\('GAMESLATE_NETCMD_DISC', 'GAMESLATE_DISC'\)/);
    });

    it("WINDOWS-19: undo takes an earlier setup's RetroArch changes back first, the block rule only once the port is off", () => {
        const main = SETUP.slice(SETUP.indexOf('if ($Undo) {'));
        const order = ['Undo-EarlierRetroArch', 'Undo-Phone', 'Undo-Disc'].map(s =>
            main.indexOf(s),
        );
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        expect(fn('Undo-Cfg')).toMatch(/Set-CfgValue \$text \$k \$state\.before\.\$k/);
        expect(fn('Undo-Disc')).toMatch(/SetEnvironmentVariable\(\$name, \$null, 'User'\)/);
    });
});

describe('the launcher and the README', () => {
    it("WINDOWS-13, TRAY-07: GameSlate.cmd runs the zip's own GameSlate.exe, asks GameSlate to open its page on its first start", () => {
        expect(LAUNCHER).toMatch(/^"%HERE%app\\GameSlate\.exe"$/m);
        /* WINDOWS-27: no node.exe left to run */
        expect(LAUNCHER).not.toMatch(/node\.exe/);
        expect(LAUNCHER).toMatch(
            /^if not defined GAMESLATE_OPEN_PAGE set "GAMESLATE_OPEN_PAGE=first-run"$/m,
        );
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_WEB_DIR=%HERE%app\\web"$/m);
        expect(LAUNCHER).toMatch(/^set "GAMESLATE_APP_DIR=%HERE:~0,-1%"$/m);
        /* the disc is found by itself, or named in the environment Explorer hands it (DISC-01, 04) */
        expect(LAUNCHER).not.toMatch(/reg query/);
    });

    it('TRAY-01: double-clicked, GameSlate.cmd starts itself again in a console host with no window, and returns', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const start = lines.findIndex(l => /^start /i.test(l));
        expect(lines[start]).toBe(
            'start "" "%CONHOST%" --headless "%SystemRoot%\\System32\\cmd.exe" /d /c ""%~f0" %HIDDEN%"',
        );
        /* the real System32's console host, from a 32-bit cmd too (the installer's 32-bit Setup.exe
         * starts one for "Run GameSlate now", and there System32 is SysWOW64, with no conhost.exe;
         * INSTALLER-05, found on the laptop 2026-12-18) */
        const conhost = lines.indexOf('set "CONHOST=%SystemRoot%\\System32\\conhost.exe"');
        expect(conhost).toBeGreaterThan(-1);
        expect(conhost).toBeLessThan(start);
        expect(lines[conhost + 1]).toBe(
            'if defined PROCESSOR_ARCHITEW6432 set "CONHOST=%SystemRoot%\\Sysnative\\conhost.exe"',
        );
        expect(lines.slice(lines.indexOf('set "HIDDEN=--hidden"'), start)[0]).toBe(
            'set "HIDDEN=--hidden"',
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
        /* nor its GameSlate.exe (an antivirus may take an unsigned exe away: WINDOWS-27) */
        const noExe = lines.indexOf('if not exist "%HERE%app\\GameSlate.exe" goto noapp');
        expect(noExe).toBeGreaterThan(0);
        expect(noExe).toBeLessThan(start);
        const noapp = lines.indexOf(':noapp');
        expect(lines.slice(noapp + 1, noapp + 6).join('\n')).toMatch(
            /^echo GameSlate's app folder, or its GameSlate\.exe, is missing[\s\S]*rename update\\previous to app[\s\S]*antivirus took GameSlate\.exe away[\s\S]*\npause\nexit \/b 1$/,
        );
        /* the one start: the hidden copy never starts another */
        expect(lines.filter(l => /^start /i.test(l))).toHaveLength(1);
    });

    it('TRAY-14: before it starts GameSlate, GameSlate.cmd opens one already running, and stops in its window when another program holds the port', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const start = lines.findIndex(l => /^start /i.test(l));
        const open = lines.indexOf('"%HERE%app\\GameSlate.exe" open');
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
        expect(README).toMatch(/Starting GameSlate again while it runs\s+opens it in your browser/);
    });

    it('TRAY-11: the hidden copy writes everything to GameSlate.log, keeping the start before, and never waits on a key', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const hidden = lines.indexOf(':hiddenopen');
        expect(lines.slice(hidden + 1, hidden + 3)).toEqual(['set "OPEN_NOW=yes"', ':hidden']);
        expect(lines.slice(hidden + 3, hidden + 7)).toEqual([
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
        expect(README).toMatch(/The\s+publisher could not be verified": choose Run/);
        expect(README).toMatch(/signed scripts turned off for that one run/);
        expect(README).not.toMatch(/Run with PowerShell"\. It asks/);
    });

    it('WINDOWS-23: the README covers a Public network', () => {
        expect(README).toMatch(
            /Settings > Network & internet > Wi-Fi \(or\s+Ethernet\) > your network > Network profile type: Private/,
        );
    });

    it('WINDOWS-20: the README says what it does, each change and its undo, the disc, no BIOS, unsigned, updates off until turned on, logs', () => {
        for (const said of [
            /second screen/,
            /Setup-GameSlate\.cmd -Undo/,
            /runs as administrator, GameSlate can't read it/,
            /An earlier GameSlate setup changed RetroArch/,
            /retroarch\.cfg\.gameslate-<date>\.bak/,
            /no longer changes RetroArch's settings/,
            /port 4310/,
            /GAMESLATE_NETCMD_DISC/,
            /GAMESLATE_DISC/,
            /Your own dump of Castlevania: Symphony of the Night/,
            /PCSX-ReARMed needs no BIOS/,
            /isn't signed/,
            /Updates are off until you turn them on/,
            /tells GitHub this laptop's internet address/,
            /rename app to app-broken and update\\previous to app/,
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
            /Then your browser opens GameSlate\. Starting GameSlate again while it runs opens it in your browser\./,
            /Open GameSlate, Restart GameSlate \(if your phone stops following the game\) and Quit\s+GameSlate/,
            /send GameSlate\.log from GameSlate's folder/,
            /GameSlate\.previous\.log/,
        ])
            expect(README).toMatch(said);
        expect(README).not.toMatch(/close its window/);
    });
});

describe('the Windows CI jobs', () => {
    it('WINDOWS-26: every Windows job runs on windows-latest and on windows-2022, each to its end', () => {
        const ci = fs.readFileSync(path.join(DIR, '../../.github/workflows/ci.yml'), 'utf8');
        const jobs = ci.split(/\n(?= {2}[\w-]+:\n)/).filter(j => /windows-(latest|20\d\d)/.test(j));
        expect(jobs.map(j => j.match(/^ {2}([\w-]+):/)?.[1])).toEqual([
            'windows',
            'windows-launcher',
        ]);
        for (const job of jobs) {
            expect(job).toMatch(
                /\n {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}os: \[windows-latest, windows-2022\]\n {4}runs-on: \$\{\{ matrix\.os \}\}\n/,
            );
            /* no leg is let off: a step that fails on one image fails the run */
            expect(job).not.toMatch(/continue-on-error|matrix\.os [!=]=/);
        }
    });
});

describe('the launcher swaps in an update', () => {
    it('UPDATES-16: before the start, with no ( ) block around a path, again only on exit code 75; run on Windows by CI', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        const at = (line: string) => lines.indexOf(line);
        expect(at('if exist "%HERE%update\\next\\gameslate.mjs" call :swap')).toBeGreaterThan(0);
        expect(at('if exist "%HERE%update\\next\\gameslate.mjs" call :swap')).toBeLessThan(
            at('"%HERE%app\\GameSlate.exe"'),
        );
        expect(lines[at('"%HERE%app\\GameSlate.exe"') + 1]).toBe('set "CODE=%ERRORLEVEL%"');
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
            /\n {2}windows-launcher:\n[\s\S]*run: node tools\/check-windows-launcher\.mjs\n/,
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
        'WINDOWS-25: sets each key once, keeping every other line and the line endings',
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
        "WINDOWS-17: an earlier rule reaches its own GameSlate.exe by its program, never another's or a Store app's",
        { timeout: 60_000 },
        () => {
            const out = call(
                [
                    "Test-RuleReaches 'C:\\G\\app\\GameSlate.exe' '' 'C:\\G\\app\\GameSlate.exe'",
                    "Test-RuleReaches 'Any' '' 'C:\\G\\app\\GameSlate.exe'",
                    "Test-RuleReaches 'C:\\Firefox\\firefox.exe' '' 'C:\\G\\app\\GameSlate.exe'",
                    "Test-RuleReaches 'C:\\G\\app\\GameSlate.exe' 'S-1-15-2-1' 'C:\\G\\app\\GameSlate.exe'",
                ].join('; '),
            );
            expect(out.trim().split('\n')).toEqual(['True', 'False', 'False', 'False']);
        },
    );

    /*
     * An earlier setup's changes, in a folder of the test's own: its record (the state file,
     * pointed at by $StateFile) and a retroarch.cfg with the port turned on. The player's answer,
     * RetroArch's processes, the folders an earlier setup looked in and the firewall are stubbed;
     * an elevated step is only printed.
     */
    const ENABLED =
        'video_driver = "gl"\r\nnetwork_cmd_enable = "true"\r\nnetwork_cmd_port = "55355"\r\nnetwork_cmd_bind_address = "127.0.0.1"\r\n';
    function earlier(name: string, cfgThere: boolean, enabledBefore = 'false') {
        const linux = path.join(linuxDir, name);
        fs.mkdirSync(linux, { recursive: true });
        const cfg = `${winDir}\\${name}\\retroarch.cfg`;
        if (cfgThere) fs.writeFileSync(path.join(linux, 'retroarch.cfg'), ENABLED);
        const before = {
            network_cmd_enable: enabledBefore,
            network_cmd_port: null,
            network_cmd_bind_address: null,
        };
        fs.writeFileSync(path.join(linux, 'state.json'), JSON.stringify({ cfg, before }));
        return { linux, state: `${winDir}\\${name}\\state.json`, folder: `${winDir}\\${name}` };
    }
    interface Stubs {
        yes: boolean;
        blockRule: boolean;
        /* folders an earlier setup looked in, besides the recorded file's */
        folders?: string[];
        /* RetroArch's processes, one answer per call (the last repeats) */
        running?: boolean[];
    }
    const ps = (b: boolean) => `$${String(b)}`;
    const offerBack = (state: string, o: Stubs) =>
        call(
            `$StateFile = '${state}'; function Say($t) { Write-Host $t }; ` +
                `function Approve($q) { Write-Host "asked: $q"; return ${ps(o.yes)} }; ` +
                `$script:runs = @(${(o.running ?? [false]).map(ps).join(', ')}); $script:run = 0; ` +
                `function Get-RetroArchProcesses { $r = $script:runs[[Math]::Min($script:run, $script:runs.Count - 1)]; $script:run++; if ($r) { @('RetroArch') } else { @() } }; ` +
                `function Get-RetroArchFolders { return , @(${(o.folders ?? []).map(f => `'${f}'`).join(', ')}) }; ` +
                `function Test-BlockRuleThere { ${ps(o.blockRule)} }; ` +
                `function Start-Elevated($step) { Write-Host "elevated $step" }; ` +
                `try { Step-EarlierRetroArch } catch { Write-Host "threw: $_" }`,
        );
    const cfgOf = (e: { linux: string }) =>
        fs.readFileSync(path.join(e.linux, 'retroarch.cfg'), 'utf8');

    it(
        "WINDOWS-25: with a yes, an earlier setup's settings are put back as recorded and its block rules removed",
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-yes', true);
            const out = offerBack(e.state, { yes: true, blockRule: true });
            expect(out).toMatch(/an earlier GameSlate setup changed RetroArch's network command/);
            expect(cfgOf(e)).toBe('video_driver = "gl"\r\nnetwork_cmd_enable = "false"\r\n');
            expect(fs.existsSync(path.join(e.linux, 'state.json'))).toBe(false);
            expect(out).toMatch(/backup the earlier setup made beside it .* is left/);
            expect(out).toMatch(/^elevated RemoveBlock$/m);
            expect(out.indexOf('asked: Put')).toBeLessThan(out.indexOf('asked: Remove'));
        },
    );

    it(
        'WINDOWS-25: with a no, nothing changes, and the block rules stay while the port is on',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-no', true);
            const out = offerBack(e.state, { yes: false, blockRule: true });
            expect(cfgOf(e)).toBe(ENABLED);
            expect(fs.existsSync(path.join(e.linux, 'state.json'))).toBe(true);
            expect(out).toMatch(
                /network commands are on in .*earlier-no\\retroarch\.cfg, so the firewall rules that block their port stay/,
            );
            expect(out).not.toMatch(/asked: Remove|elevated/);
        },
    );

    it(
        'WINDOWS-25: a port that was on before the earlier setup is put back on, and the rules stay',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-wason', true, 'true');
            const out = offerBack(e.state, { yes: true, blockRule: true });
            expect(cfgOf(e)).toBe('video_driver = "gl"\r\nnetwork_cmd_enable = "true"\r\n');
            expect(fs.existsSync(path.join(e.linux, 'state.json'))).toBe(false);
            expect(out).toMatch(/so the firewall rules that block their port stay/);
            expect(out).not.toMatch(/asked: Remove|elevated/);
        },
    );

    it(
        'WINDOWS-25: with no record, the rules stay while a retroarch.cfg in the places looked has the port on, and are offered once none has',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-unrecorded', true);
            fs.rmSync(path.join(e.linux, 'state.json'));
            const none = `${winDir}\\no-such-state.json`;
            const kept = offerBack(none, { yes: true, blockRule: true, folders: [e.folder] });
            expect(kept).toMatch(/so the firewall rules that block their port stay/);
            expect(kept).not.toMatch(/asked: Remove|elevated/);
            fs.writeFileSync(path.join(e.linux, 'retroarch.cfg'), 'network_cmd_enable = "false"\n');
            const removed = offerBack(none, { yes: true, blockRule: true, folders: [e.folder] });
            expect(removed).toMatch(/^elevated RemoveBlock$/m);
        },
    );

    it(
        'WINDOWS-25: a record with no block rule left: the settings are put back, and no rule is offered',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-norule', true);
            const out = offerBack(e.state, { yes: true, blockRule: false });
            expect(cfgOf(e)).toBe('video_driver = "gl"\r\nnetwork_cmd_enable = "false"\r\n');
            expect(out).not.toMatch(/asked: Remove|elevated/);
        },
    );

    it(
        'WINDOWS-25: a RetroArch opened again before the write: nothing written, the record kept',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-reopened', true);
            const out = offerBack(e.state, { yes: true, blockRule: true, running: [false, true] });
            expect(out).toMatch(/threw: RetroArch opened again: nothing written/);
            expect(cfgOf(e)).toBe(ENABLED);
            expect(fs.existsSync(path.join(e.linux, 'state.json'))).toBe(true);
            expect(out).not.toMatch(/elevated/);
        },
    );

    it(
        "WINDOWS-25: a record that isn't one the setup wrote fails, and nothing is written",
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-bad', true);
            fs.writeFileSync(
                path.join(e.linux, 'state.json'),
                JSON.stringify({ cfg: `${e.folder}\\retroarch.cfg` }),
            );
            const out = offerBack(e.state, { yes: true, blockRule: true });
            expect(out).toMatch(/threw: The earlier setup's record .* isn't one this setup wrote/);
            expect(cfgOf(e)).toBe(ENABLED);
            expect(out).not.toMatch(/elevated/);
        },
    );

    it(
        'WINDOWS-25: while RetroArch is open, the block rules stay: its folder may not be readable',
        { timeout: 60_000 },
        () => {
            const out = offerBack(`${winDir}\\no-such-state.json`, {
                yes: true,
                blockRule: true,
                running: [true],
            });
            expect(out).toMatch(/RetroArch is open, so the setup can't tell/);
            expect(out).not.toMatch(/asked: Remove|elevated/);
        },
    );

    it(
        'WINDOWS-25: a recorded retroarch.cfg that is gone is said, its record dropped, and the rules offered',
        { timeout: 60_000 },
        () => {
            const e = earlier('earlier-gone', false);
            const out = offerBack(e.state, { yes: true, blockRule: true });
            expect(out).toMatch(/isn't there any more: nothing to put back/);
            expect(fs.existsSync(path.join(e.linux, 'state.json'))).toBe(false);
            expect(out).toMatch(/^elevated RemoveBlock$/m);
        },
    );

    it('WINDOWS-25: with no earlier changes, it says and asks nothing', { timeout: 60_000 }, () => {
        const out = offerBack(`${winDir}\\no-such-state.json`, { yes: true, blockRule: false });
        expect(out.trim()).toBe('');
    });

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
                ['/d', '/c', `${winDir}\\marked\\Setup-GameSlate.cmd`, '-WhatIf'],
                linuxDir,
                policyEnv('Restricted'),
            );
            expect(code, out).toBe(0);
            /* nothing for RetroArch's network commands is offered any more (WINDOWS-25) */
            expect(out).not.toMatch(/UDP 55355|set network_cmd_enable|start once/);
            expect(out).toMatch(/What if: .*allow inbound TCP 4310/);
            /* the disc is found by itself: the setup asks nothing about it (DISC-04) */
            expect(out).not.toMatch(/GAMESLATE_(NETCMD_)?DISC|the disc/);
            const discAfter = execFileSync('powershell.exe', [
                '-NoProfile',
                '-Command',
                "[Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')",
            ]).toString();
            expect(discAfter).toBe(discBefore);
        },
    );
});
