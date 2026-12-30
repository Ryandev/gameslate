import fs from 'node:fs';
import { readElfBuildId } from '../../elf.js';
import path from 'node:path';
import {
    OsUnsupportedError,
    type MappedPeExecutable,
    type OsProcesses,
    type ProcessEntry,
    type ProcStat,
} from '../os.js';
import { findMappedPeExecutables, LinuxProcMemoryReader, parseProcMaps } from './proc-memory.js';
import { procStatFromText } from './proc-stat.js';
import { guard } from '@mabelguide/sdk';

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
    guard(stat, `unreadable /proc/${pid}/stat: ${text.slice(0, 80)}`);
    return stat;
}

function readParentPid(pid: number): number | null {
    try {
        return procStatFromText(fs.readFileSync(procPath(pid, 'stat'), 'utf8'))?.ppid ?? null;
    } catch {
        /* Recovered: the process exited mid-scan. */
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
        /* Recovered: the process exited between matching and opening: it has no arguments to read */
        return [];
    }
}

function readUdpTables(): string[] {
    /* a kernel without IPv6 has no udp6; one without its IPv4 table can't be read at all */
    guard(fs.existsSync('/proc/net/udp'), '/proc/net/udp is not there');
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

/** The files `exeNameOf` reads, replaced in tests. */
export interface ExeFiles {
    readlink(file: string): string;
    readText(file: string): string;
}

const NODE_FILES: ExeFiles = {
    readlink: file => fs.readlinkSync(file),
    readText: file => fs.readFileSync(file, 'utf8'),
};

/* a replaced binary's link ends in this */
const DELETED_SUFFIX = / \(deleted\)$/;

/* the program's name: its link, or, when that can't be read (another user's process), its comm */
export function exeNameOf(pid: number, files: ExeFiles = NODE_FILES): string | null {
    try {
        return path.basename(files.readlink(procPath(pid, 'exe')).replace(DELETED_SUFFIX, ''));
    } catch {
        /* Recovered: another user's process has no readable exe link, so its comm names it. */
        try {
            return files.readText(procPath(pid, 'comm')).trim();
        } catch {
            /* Recovered: exited while being read */
            return null;
        }
    }
}

function list(): ProcessEntry[] {
    return listPids().flatMap(pid => {
        const exeName = exeNameOf(pid);
        const parentPid = readParentPid(pid);
        return exeName === null || parentPid === null ? [] : [{ pid, parentPid, exeName }];
    });
}

export const linuxProcesses: OsProcesses = {
    list,
    listPids,
    emulators: () => {
        throw new OsUnsupportedError(
            'linux',
            'emulators',
            "an emulator is found by its command line (a platform's identify), not by its name",
        );
    },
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
    openMemory: (pid, preferredPePath) =>
        LinuxProcMemoryReader.open(pid, preferredPePath) ?? { refused: 'failed' },
    udpSocketTables: readUdpTables,
};
