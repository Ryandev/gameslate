import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * PRINCIPLES-03: nothing a player runs writes to another process's memory. GameSlate reads a game
 * and never changes it (PRINCIPLES.md, principle 1). This scans every source file, tracked and new
 * (`git ls-files --cached --others --exclude-standard`, testing.md "Policy scans"), for the ways
 * an OS lets one process write into another:
 *   - Windows: WriteProcessMemory, NtWriteVirtualMemory, ZwWriteVirtualMemory, PROCESS_VM_WRITE,
 *     PROCESS_ALL_ACCESS, CreateRemoteThread, VirtualAllocEx,
 *     VirtualProtectEx;
 *   - Linux: process_vm_writev, ptrace itself (any call), PTRACE_POKE*, PTRACE_SET*REGS*, and a
 *     process's /proc/<pid>/mem (or a variable named for a memory file) opened for writing.
 * Files read: .ts .tsx .mts .cts .mjs .cjs .js .py .sh .ps1 .service .c .h, and the extensionless
 * launch wrappers directly under deploy/. It reads text one line at a time, so it is a net, not a
 * proof: a call whose name is built from pieces or split over lines, a native add-on, numeric open
 * flags, macOS calls (vm_write, task_for_pid) and anything under tests/ get past it. Reviewing for those is review-security's job (.claude/agents).
 *
 * Not scanned: tests, which quote the names; Markdown; and the allowlist below.
 */
const ROOT = path.resolve(import.meta.dirname, '..');

/** Folders whose code is allowed to write to a running emulator, with why. Nothing else is. */
export const ALLOWED: Readonly<Record<string, string>> = {
    'packages/drive/':
        "the developer tool behind `gameslate drive`: it starts its own BizHawk or RetroArch and writes RAM through that emulator's own scripting (`--poke`), to test a plugin's reads. It is not part of what a player runs, but it ships in the same command today (#337 tracks that)",
};

const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|mjs|cjs|js|py|sh|ps1|service|c|h)$|^deploy\/[^/.]+$/;
const TEST_FILE = /(?:^|\/)(?:tests\/|[^/]+\.test\.tsx?$)/;

const WRITE_API = [
    /\b(?:Nt|Zw)?WriteProcessMemory\b/,
    /\b(?:Nt|Zw)WriteVirtualMemory\b/,
    /process_vm_writev/,
    /\bPROCESS_VM_WRITE\b/,
    /\bPROCESS_ALL_ACCESS\b/,
    /\bCreateRemoteThread(?:Ex)?\b/,
    /\bVirtualAllocEx\b/,
    /\bVirtualProtectEx\b/,
    /\bPTRACE_(?:POKE\w*|SET\w*REGS\w*)\b/,
    /\bptrace\s*\(/,
    /['"`]ptrace['"`]/,
];

const NAMES_MEMORY_FILE = /\/proc\/[^\s'"`]*\bmem\b|\bmemPath\b|\bmemoryFile\s*\(|\bmemFile\b/;
const WRITE_MODE =
    /\bO_(?:RDWR|WRONLY|APPEND)\b|\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream)\s*\(|['"`](?:r\+b?|rs\+|w\+?b?|wx|a\+?b?|ax)['"`]|\bof=\/proc\/|>\s*\/proc\//;

function sourceFiles(root: string, env: NodeJS.ProcessEnv): string[] {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
        cwd: root,
        encoding: 'utf8',
        env,
    })
        .split('\0')
        .filter(
            file =>
                file !== '' &&
                SOURCE_FILE.test(file) &&
                !TEST_FILE.test(file) &&
                !Object.keys(ALLOWED).some(prefix => file.startsWith(prefix)) &&
                fs.existsSync(path.join(root, file)),
        );
}

/** `file:line` for each line that calls a way to write into another process's memory. */
export function memoryWritesIn(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    const found: string[] = [];
    for (const file of sourceFiles(root, env)) {
        const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
        lines.forEach((line, i) => {
            const writes =
                WRITE_API.some(pattern => pattern.test(line)) ||
                (NAMES_MEMORY_FILE.test(line) && WRITE_MODE.test(line));
            if (writes) found.push(`${file}:${i + 1}`);
        });
    }
    return found;
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe('no way to write to another process', () => {
    it('PRINCIPLES-03: no tracked or new source file outside the allowlist writes to a process', () => {
        expect(memoryWritesIn(ROOT)).toEqual([]);
    });

    it('PRINCIPLES-03: names why each allowlisted folder may', () => {
        for (const [folder, why] of Object.entries(ALLOWED)) {
            expect(fs.existsSync(path.join(ROOT, folder)), folder).toBe(true);
            expect(why.length, folder).toBeGreaterThan(40);
        }
    });

    it('PRINCIPLES-03: catches a new file that breaks the rule, and spares reads and the allowlist', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-memory-writes-'));
        const put = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            fs.writeFileSync(path.join(dir, file), text);
        };
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            put('packages/sources/src/reads.ts', "fs.openSync(`/proc/${pid}/mem`, 'r');\n");
            put('packages/drive/src/poke.ts', 'k32.func("WriteProcessMemory");\n');
            put('packages/sources/src/win.test.ts', 'WriteProcessMemory\n');
            put('docs/note.md', 'WriteProcessMemory\n');
            expect(memoryWritesIn(dir, outsideGit)).toEqual([]);

            /* new, never added to git: found all the same */
            put('packages/daemon/src/a.ts', "k32.func('int WriteProcessMemory(h, a, b, n, w)');\n");
            put('packages/daemon/src/b.ts', "fs.openSync(`/proc/${pid}/mem`, 'r+');\n");
            put(
                'packages/daemon/src/c.ts',
                'libc.func("long ptrace(int r, int p, void *a, void *d)");\n',
            );
            put(
                'packages/daemon/src/d.ts',
                'const fd = fs.openSync(memPath, fs.constants.O_RDWR);\n',
            );
            put('packages/sources/src/h.mts', 'k32.WriteProcessMemory(h, a, b, n, w);\n');
            put('native/i.c', 'WriteProcessMemory(h, a, b, n, w);\n');
            put('native/j.h', 'long r = syscall(SYS_process_vm_writev, pid);\n');
            put('deploy/gs-wrapper', 'gdb -batch -ex "call ptrace(5, $pid, 0, 0)"\n');
            put('deploy/clean-wrapper', 'exec "$@"\n');
            put('tools/e.py', "open('/proc/%d/mem' % pid, 'w+b')\n");
            put('packages/sources/src/f.ts', 'const PTRACE_POKEDATA = 5;\n');
            put(
                'packages/sources/src/g.ts',
                'const open = OpenProcess(PROCESS_VM_WRITE, 0, pid);\n',
            );
            expect(memoryWritesIn(dir, outsideGit).sort()).toEqual([
                'deploy/gs-wrapper:1',
                'native/i.c:1',
                'native/j.h:1',
                'packages/daemon/src/a.ts:1',
                'packages/daemon/src/b.ts:1',
                'packages/daemon/src/c.ts:1',
                'packages/daemon/src/d.ts:1',
                'packages/sources/src/f.ts:1',
                'packages/sources/src/g.ts:1',
                'packages/sources/src/h.mts:1',
                'tools/e.py:1',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
