import fs from 'node:fs';
import path from 'node:path';
import { PLATFORMS, type Platform, type RamObject } from '@gameslate/sources';

/*
 * `gameslate drive ram <pid> <out>`: a console's RAM, for evidence from a headless run on the
 * gaming PC (docs/emulator-driving.md). Flycast and Dolphin keep the console's memory in a
 * shared-memory object they unlink once mapped but keep open, so /proc/<pid>/fd/<n> still opens
 * it. That isn't ptrace, which ptrace_scope=1 keeps to the launch wrapper. Only an object a
 * platform names (Platform.ramObject) is read, and only the RAM at its start.
 */

/** How the dump reads /proc: a fake tree in tests. */
export interface ProcFds {
    /** the folder holding the per-process folders */
    root: string;
    /** where an fd's link points, as /proc shows it ("/dev/shm/dcnzorz_mem (deleted)") */
    readLink: (fdPath: string) => string;
}

const PROC: ProcFds = { root: '/proc', readLink: p => fs.readlinkSync(p) };

/** A console's RAM object, open in the emulator on `fdPath`. */
export interface OpenRam {
    platform: Platform;
    object: RamObject;
    fdPath: string;
}

const isGone = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/* the RAM object open on one fd, by the platforms' names for theirs, and its inode; null for any
 * other fd, or one the emulator closed since the folder was listed (it runs on meanwhile) */
function ramOn(
    fdPath: string,
    platforms: readonly Platform[],
    proc: ProcFds,
): { open: OpenRam; inode: number } | null {
    try {
        const link = proc.readLink(fdPath);
        const platform = platforms.find(p => p.ramObject?.name.test(link));
        const object = platform?.ramObject;
        if (!platform || !object) return null;
        return { open: { platform, object, fdPath }, inode: fs.statSync(fdPath).ino };
    } catch (e) {
        if (isGone(e)) return null;
        throw e;
    }
}

/**
 * The console RAM object process `pid` has open. Throws when it has none, or two (two fds on one
 * object are one: the same inode).
 */
export function findOpenRam(
    pid: number,
    platforms: readonly Platform[],
    proc: ProcFds = PROC,
): OpenRam {
    const fdDir = path.join(proc.root, String(pid), 'fd');
    const byInode = new Map<string, OpenRam>();
    for (const fd of fs.readdirSync(fdDir)) {
        const found = ramOn(path.join(fdDir, fd), platforms, proc);
        if (found) byInode.set(String(found.inode), found.open);
    }
    const [first, ...more] = byInode.values();
    if (!first) {
        const names = platforms.flatMap(p => (p.ramObject ? [p.ramObject.label] : []));
        throw new Error(`process ${pid} has no console RAM object open (${names.join(', ')})`);
    }
    if (more.length > 0) {
        throw new Error(
            `process ${pid} has ${byInode.size} console RAM objects open, so which one the game uses can't be told`,
        );
    }
    return first;
}

/** The first `bytes` of the object open on `fdPath`; throws when it holds fewer. */
export function readRamSpan(fdPath: string, bytes: number): Uint8Array {
    const fd = fs.openSync(fdPath, 'r');
    try {
        const ram = new Uint8Array(bytes);
        let at = 0;
        while (at < bytes) {
            const n = fs.readSync(fd, ram, at, bytes - at, at);
            if (n === 0) break;
            at += n;
        }
        if (at < bytes) {
            throw new Error(`the RAM object holds ${at} bytes, fewer than the console's ${bytes}`);
        }
        return ram;
    } finally {
        fs.closeSync(fd);
    }
}

/** Holds process `pid` still (SIGSTOP) while `read` runs, so the RAM is one moment. */
export type Hold = <T>(pid: number, read: () => T) => T;

/**
 * Writes the RAM of the console process `pid` runs to `out` (never over a file that's there),
 * read while `hold` stops the emulator; what was written.
 */
export function dumpRam(
    { pid, out, hold }: { pid: number; out: string; hold: Hold },
    platforms: readonly Platform[] = PLATFORMS,
    proc: ProcFds = PROC,
): { platform: string; object: string; bytes: number } {
    const open = findOpenRam(pid, platforms, proc);
    const ram = hold(pid, () => readRamSpan(open.fdPath, open.object.bytes));
    fs.writeFileSync(out, ram, { flag: 'wx' });
    return { platform: open.platform.id, object: open.object.label, bytes: ram.length };
}

/** `ram <pid> <out.bin>`: the dump, said as JSON; null for arguments it doesn't take. */
export function ramCommand(
    args: readonly string[],
    hold: Hold,
    platforms: readonly Platform[] = PLATFORMS,
    proc: ProcFds = PROC,
): number | null {
    const [pidText, out] = args;
    const pid = Number(pidText);
    if (args.length !== 2 || !out || !Number.isInteger(pid) || pid <= 0) return null;
    const dumped = dumpRam({ pid, out, hold }, platforms, proc);
    process.stdout.write(`${JSON.stringify({ ...dumped, out })}\n`);
    return 0;
}
