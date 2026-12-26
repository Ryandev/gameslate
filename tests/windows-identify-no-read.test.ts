import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Identifying a Windows program asks for no right to read it (WINGAME-05, OSPROC-06): the daemon's
 * identification files hold a narrow opener, never kernel32, and the sources entry exports none of
 * the read rights. Habit alone must not keep a read right out of this step. */

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const IDENTIFICATION = [
    'packages/daemon/src/attach/windows-program-gate.ts',
    'packages/daemon/src/attach/windows-program-identity.ts',
    'packages/daemon/src/attach/windows-game-open.ts',
    'packages/daemon/src/attach/program-attach.ts',
    'packages/daemon/src/attach/program-access.ts',
    'packages/daemon/src/attach/windows-programs.ts',
];
const FORBIDDEN = [
    /\bopenProcess\b/,
    /\bREAD_ACCESS\b/,
    /\bPROCESS_VM_READ\b/,
    /\bKernel32\b/,
    /\breadMemory\b/,
];

describe('WINGAME-05: the daemon identifies a program without a way to read it', () => {
    it.each(IDENTIFICATION)('WINGAME-05: %s names no kernel32 call or read right', file => {
        const source = read(file);
        for (const word of FORBIDDEN) expect(source, `${file} ${word}`).not.toMatch(word);
        expect(source).not.toMatch(/windows-memory/);
    });

    it('WINGAME-05: the sources entry exports only the emulator names and the narrow opener of windows-memory and windows-program', () => {
        const index = read('packages/sources/src/index.ts');
        expect(index).not.toMatch(/export \* from '\.\/os\/windows\/windows-(memory|program)\.js'/);
        const named = [
            ...index.matchAll(
                /export \{([^}]*)\} from '\.\/os\/windows\/windows-(?:memory|program)\.js'/g,
            ),
        ];
        const names = named.flatMap(m =>
            (m[1] ?? '').split(',').map(n => n.trim().replace(/^type /, '')),
        );
        for (const word of FORBIDDEN) for (const n of names) expect(n).not.toMatch(word);
        expect(names).toContain('isEmulatorExecutable');
        expect(names).toContain('programOpener');
    });
});
