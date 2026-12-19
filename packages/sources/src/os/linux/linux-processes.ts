import fs from 'node:fs';
import { readElfBuildId } from '../../elf.js';
import type { MappedPeExecutable, OsProcesses, ProcStat } from '../os.js';
import { findMappedPeExecutables, LinuxProcMemoryReader, parseProcMaps } from './proc-memory.js';
import { procStatFromText } from './proc-stat.js';

const procPath = (pid: number, file: string) => `/proc/${pid}/${file}`;

/** The real /proc. Throws on a stat line the kernel wouldn't write: descent can't be guessed. */
function readStat(pid: number): ProcStat | null {
    let text: string;
    try {
        text = fs.readFileSync(procPath(pid, 'stat'), 'utf8');
    } catch (e) {
        /* the process exited (ENOENT), or exited while being read (ESRCH) */
        if (e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ESRCH'))
            return null;
        throw e;
    }
    const stat = procStatFromText(text);
    if (!stat) throw new Error(`unreadable /proc/${pid}/stat: ${text.slice(0, 80)}`);
    return stat;
}

function readParentPid(pid: number): number | null {
    try {
        return procStatFromText(fs.readFileSync(procPath(pid, 'stat'), 'utf8'))?.ppid ?? null;
    } catch {
        /* The process exited mid-scan. */
        return null;
    }
}

function readCommandLine(pid: number): string[] {
    try {
        return fs
            .readFileSync(procPath(pid, 'cmdline'), 'latin1')
            .split('\0')
            .filter(a => a !== '');
    } catch {
        /* the process exited between matching and opening: it has no arguments to read */
        return [];
    }
}

function readUdpTables(): string[] {
    /* a kernel without IPv6 has no udp6; one without its IPv4 table can't be read at all */
    if (!fs.existsSync('/proc/net/udp')) throw new Error('/proc/net/udp is not there');
    return ['/proc/net/udp', '/proc/net/udp6'].flatMap(file =>
        fs.existsSync(file) ? [fs.readFileSync(file, 'utf8')] : [],
    );
}

function listPids(): number[] {
    return fs
        .readdirSync('/proc')
        .filter(entry => /^\d+$/.test(entry))
        .map(Number);
}

export const linuxProcesses: OsProcesses = {
    listPids,
    ownerUid: pid => fs.statSync(`/proc/${pid}`).uid,
    isRunning: pid => fs.existsSync(`/proc/${pid}`),
    commandLine: readCommandLine,
    exePath: pid => fs.readlinkSync(procPath(pid, 'exe')),
    workingDirectory: pid => fs.readlinkSync(procPath(pid, 'cwd')),
    environment: pid => fs.readFileSync(procPath(pid, 'environ'), 'utf8'),
    stat: readStat,
    parentPid: readParentPid,
    executableBuildId: pid => readElfBuildId(procPath(pid, 'exe')),
    mappedPeExecutables: (pid): MappedPeExecutable[] =>
        findMappedPeExecutables(parseProcMaps(fs.readFileSync(procPath(pid, 'maps'), 'utf8'))),
    memoryFile: pid => procPath(pid, 'mem'),
    openMemory: (pid, preferredPePath) => LinuxProcMemoryReader.open(pid, preferredPePath),
    udpSocketTables: readUdpTables,
};
