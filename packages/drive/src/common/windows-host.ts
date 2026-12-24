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
 * One argument of a Windows command line: they are joined with spaces, so a value with spaces is
 * wrapped in double quotes (after its `--flag=`).
 */
export function windowsArg(arg: string): string {
    if (!/\s/.test(arg)) return arg;
    const flag = /^(--[\w-]+=)(.*)$/.exec(arg);
    return flag?.[1] !== undefined ? `${flag[1]}"${flag[2] ?? ''}"` : `"${arg}"`;
}

/** The Windows desktop programs are started on: its own, so none can come to the user's front. */
const DESKTOP = 'gameslate-drive';
/*
 * How long the starter waits for the program's windows: Windows removes a desktop nobody holds,
 * and the program only takes hold of it as its first window opens. A bound, not a wait: it ends
 * as soon as the program is ready.
 */
const PROGRAM_READY_MS = 60_000;
/* one start at a time, so a retry looks for the program only once the first try is through */
const START_TURN = 'Local\\gameslate-drive-start';
const START_TURN_MS = 120_000;

/*
 * CreateDesktop and CreateProcess with STARTUPINFO.lpDesktop, which Start-Process has no option
 * for. 0x10000000 is GENERIC_ALL. The PID comes back from CreateProcess.
 */
const DESKTOP_STARTER = `
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text;
public static class GameSlateDesktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct StartupInfo {
    public int cb; public string reserved; public string desktop; public string title;
    public int x, y, width, height, columns, rows, fill, flags; public short show, reserved2Size;
    public IntPtr reserved2, stdin, stdout, stderr; }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcessW(string exe, StringBuilder line, IntPtr processSecurity, IntPtr threadSecurity,
    bool inherit, uint flags, IntPtr environment, string dir, ref StartupInfo startup, out ProcessInfo started);
  public static int Start(string desktop, string exe, string args, string dir) {
    if (CreateDesktopW(desktop, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) throw new Win32Exception();
    var startup = new StartupInfo(); startup.cb = Marshal.SizeOf(typeof(StartupInfo)); startup.desktop = "WinSta0\\\\" + desktop;
    ProcessInfo started;
    if (!CreateProcessW(exe, new StringBuilder("\\"" + exe + "\\" " + args), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, dir, ref startup, out started))
      throw new Win32Exception();
    return started.pid; } }`;

/**
 * The PowerShell that starts a program on a desktop of its own and prints its PID. Every value
 * goes in as a single-quoted PowerShell string (only `'` is special there, doubled), and the
 * command reaches PowerShell as one argv entry, never through a shell: a hand-typed launch once
 * lost the apostrophe in "Yoshi's Story", so BizHawk opened with no game.
 *
 * Its own desktop, because a minimized start isn't enough: on 2026-12-23 BizHawk held the
 * foreground for 0.8 s, 4 s after one, so what the user was typing went to it.
 *
 * Asked again, it gives back the program it already started: `powershell()` retries a call WSL
 * dropped, and one dropped after the start left two BizHawks on one run (2026-12-23). The
 * arguments name the run's own folder, so they tell this run's from any other.
 */
export function startCommand(exe: string, args: readonly string[], workingDir: string): string {
    const line = psQuote(args.map(windowsArg).join(' '));
    return [
        `$ErrorActionPreference = 'Stop'`,
        `$line = ${line}`,
        `$turn = New-Object System.Threading.Mutex($false, ${psQuote(START_TURN)})`,
        /* the last starter exits holding it, which counts as giving it up */
        `try { if (-not $turn.WaitOne(${START_TURN_MS})) { throw 'another start is still going' } } catch [System.Threading.AbandonedMutexException] { }`,
        `$started = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq ${psQuote(exe)} -and $_.CommandLine -and $_.CommandLine.Contains($line) } | Select-Object -First 1`,
        `if ($started) { $started.ProcessId; exit 0 }`,
        `Add-Type -TypeDefinition ${psQuote(DESKTOP_STARTER)}`,
        `$id = [GameSlateDesktop]::Start(${psQuote(DESKTOP)}, ${psQuote(exe)}, $line, ${psQuote(workingDir)})`,
        `$program = Get-Process -Id $id`,
        `if (-not $program.WaitForInputIdle(${PROGRAM_READY_MS})) { throw "it opened no window in ${PROGRAM_READY_MS / 1000} s" }`,
        `$id`,
    ].join('\n');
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
