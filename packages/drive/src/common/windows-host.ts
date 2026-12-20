import { execFileSync } from 'node:child_process';
import { guard } from '@gameslate/sdk';

/*
 * Running programs on the Windows host from WSL. Windows executables are normally started by
 * the WSLInterop binfmt handler, but Ubuntu's mono-complete registers a `cli` handler that
 * claims every PE file first and fails ("run-detectors: unable to find an interpreter"), and
 * would run a .NET EmuHawk.exe under Mono. Calling WSL's loader (`/init <exe> …`) directly
 * always reaches Windows.
 */

const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const WSL_LOADER = '/init';

/*
 * WSL's interop channel sometimes drops a call under load ("UtilAcceptVsock: accept4 failed
 * 110"); one failed check once ended a 30-minute run. Calls are retried a few times.
 */
const POWERSHELL_ATTEMPTS = 4;
const RETRY_DELAY_MS = 2000;

/** Runs a PowerShell command on Windows; its output, trimmed. */
export function powershell(
    command: string,
    run: typeof execFileSync = execFileSync,
    delayMs = RETRY_DELAY_MS,
): string {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < POWERSHELL_ATTEMPTS; attempt++) {
        try {
            return run(
                WSL_LOADER,
                [POWERSHELL, '-NoProfile', '-NonInteractive', '-Command', command],
                {
                    encoding: 'utf8',
                    /* Windows can't use a WSL working directory (UNC) */
                    cwd: '/mnt/c',
                },
            )
                .toString()
                .replace(/\r/g, '')
                .trim();
        } catch (e) {
            /* Recovered: wait and try again; the last error is thrown once the attempts run out. */
            lastError = e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
        }
    }
    throw lastError instanceof Error ? lastError : new Error(`PowerShell failed: ${command}`);
}

/** A PowerShell single-quoted string. */
export const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The Windows user's %LOCALAPPDATA%, as a WSL path. */
export function localAppData(): string {
    const win = powershell('$env:LOCALAPPDATA');
    return execFileSync('wslpath', ['-u', win], { encoding: 'utf8' }).trim();
}

/**
 * One argument of a Windows command line: Start-Process joins them with spaces unquoted, so a
 * value with spaces is wrapped in double quotes (after its `--flag=`).
 */
export function windowsArg(arg: string): string {
    if (!/\s/.test(arg)) return arg;
    const flag = /^(--[\w-]+=)(.*)$/.exec(arg);
    return flag?.[1] !== undefined ? `${flag[1]}"${flag[2] ?? ''}"` : `"${arg}"`;
}

/**
 * The PowerShell that starts a program and prints its PID. Every value goes in as a
 * single-quoted PowerShell string (only `'` is special there, doubled), and the command reaches
 * PowerShell as one argv entry, never through a shell: a hand-typed launch once lost the
 * apostrophe in "Yoshi's Story", so BizHawk opened with no game.
 */
export function startCommand(exe: string, args: readonly string[], workingDir: string): string {
    const argList = args.map(a => psQuote(windowsArg(a))).join(',');
    /* minimized, so an unattended run doesn't sit in front of whoever is at the desktop */
    return `(Start-Process -FilePath ${psQuote(exe)} -WorkingDirectory ${psQuote(workingDir)} -ArgumentList @(${argList}) -WindowStyle Minimized -PassThru).Id`;
}

/** Starts a Windows program; its PID. */
export function startWindowsProgram(
    exe: string,
    args: readonly string[],
    workingDir: string,
): number {
    const out = powershell(startCommand(exe, args, workingDir));
    const pid = Number(out);
    guard(Number.isInteger(pid) && !(pid <= 0), `couldn't start ${exe}: ${out}`);
    return pid;
}

export function windowsProcessAlive(pid: number): boolean {
    return powershell(`[bool](Get-Process -Id ${pid} -ErrorAction SilentlyContinue)`) === 'True';
}

/**
 * Ends exactly this process (and nothing else). PowerShell exits 1 when the last statement sets
 * `$? = $false`, which `Stop-Process -ErrorAction SilentlyContinue` does when the process just
 * exited on its own (`client.exit()`); `; exit 0` keeps an already-gone PID from failing the run.
 */
export const killCommand = (pid: number) =>
    `Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue; exit 0`;

export function killWindowsProcess(pid: number): void {
    powershell(killCommand(pid));
}

/**
 * The PowerShell that prints the PIDs of every process with this image name, one a line. It
 * filters the full list rather than `Get-Process -Name`, whose "none found" is an error that
 * would have to be silenced along with any real one.
 */
export const processesNamedCommand = (name: string) =>
    `Get-Process | Where-Object { $_.ProcessName -eq ${psQuote(name)} } | ForEach-Object { $_.Id }`;

/** The PIDs of the Windows processes with this image name (no `.exe`). */
export function windowsProcessesNamed(
    name: string,
    run: (command: string) => string = powershell,
): number[] {
    const out = run(processesNamedCommand(name));
    return out === ''
        ? []
        : out.split('\n').map(line => {
              const pid = Number(line.trim());
              guard(
                  Number.isInteger(pid) && !(pid <= 0),
                  `Get-Process printed "${line}", not a PID`,
              );
              return pid;
          });
}

/** The WSL distribution's name, for `\\wsl.localhost\<name>\…` paths. */
export function wslDistro(): string {
    const name = process.env.WSL_DISTRO_NAME;
    guard(name, 'not running under WSL (no WSL_DISTRO_NAME)');
    return name;
}
