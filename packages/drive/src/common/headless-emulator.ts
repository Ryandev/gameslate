import fs from 'node:fs';
import path from 'node:path';

/*
 * Which emulator a headless game runs in, from the processes under its gamescope: by each
 * process's executable, not its name, since a process names itself what it likes (RetroArch's
 * Dolphin core runs as "Video thread", RPCS3's AppImage as "AppRun.wrapped": 2026-12-14, when
 * gs-game shot looked for a process named retroarch and grabbed a black window instead).
 * A Windows emulator under Wine runs as Wine's preloader, so it's known by the program its
 * command line starts with (`Z:\…\xenia_canary.exe`).
 */

/** What a process is: its executable's path and its arguments. */
export interface ProcessInfo {
    pid: number;
    exe: string;
    args: readonly string[];
}

/* Xenia's Windows executables, as Wine names the program a preloader runs */
const XENIA_EXE = /^xenia(?:_canary)?\.exe$/i;
const WINE_PRELOADER = /^wine(?:64)?-preloader$/;

/** The emulator a press goes to (`rpcs3`, `xenia`, `retroarch:<core>`) and the process that is it. */
export interface HeadlessEmulator {
    emulator: string;
    pid: number;
}

/* RetroArch's core: `-L <path>` or `--libretro <path>`, named as its file without `_libretro.so` */
function retroarchCore(args: readonly string[]): string | null {
    for (let i = 0; i < args.length - 1; i++) {
        if (args[i] === '-L' || args[i] === '--libretro')
            return path.basename(args[i + 1] ?? '').replace(/_libretro\.so$/, '');
    }
    return null;
}

function emulatorOfProcess(p: ProcessInfo): string | null {
    const name = path.basename(p.exe);
    if (name === 'rpcs3') return 'rpcs3';
    if (WINE_PRELOADER.test(name) && XENIA_EXE.test(p.args[0]?.split(/[\\/]/).pop() ?? ''))
        return 'xenia';
    if (name === 'retroarch') {
        const core = retroarchCore(p.args);
        if (core === null) throw new Error(`RetroArch (process ${p.pid}) was started with no core`);
        return `retroarch:${core}`;
    }
    return null;
}

/** The one emulator among `processes`, or undefined when there's none (a native port); throws
 * when there's more than one. */
export function findHeadlessEmulator(
    processes: readonly ProcessInfo[],
): HeadlessEmulator | undefined {
    const found = processes.flatMap(p => {
        const emulator = emulatorOfProcess(p);
        return emulator === null ? [] : [{ emulator, pid: p.pid }];
    });
    if (found.length > 1)
        throw new Error(
            `more than one emulator among the game's processes: ${found.map(f => `${f.emulator} (${f.pid})`).join(', ')}`,
        );
    return found[0];
}

/** A process's executable and arguments, from /proc (`procRoot` in tests); undefined when it
 * has gone (a short-lived child, between listing the tree and reading it). */
export function findProcessInfo(pid: number, procRoot = '/proc'): ProcessInfo | undefined {
    const dir = path.join(procRoot, String(pid));
    try {
        const args = fs.readFileSync(path.join(dir, 'cmdline'), 'latin1').split('\0');
        if (args[args.length - 1] === '') args.pop();
        return { pid, exe: fs.readlinkSync(path.join(dir, 'exe')), args };
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return undefined;
        throw e;
    }
}
