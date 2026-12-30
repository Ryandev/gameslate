import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LINUX_UNINSTALL_COMMANDS } from '../packages/web/src/panels/UninstallLinux.js';

/* SETTINGS-771: the commands Settings shows undo what the installer put where */
describe('the Linux uninstall commands', () => {
    const installer = readFileSync('deploy/linux/install-release.sh', 'utf8');
    it('SETTINGS-771: the manual holds the same lines', () => {
        const manual = readFileSync('docs/install-linux-manual.md', 'utf8');
        for (const line of LINUX_UNINSTALL_COMMANDS.split('\n'))
            expect(manual).toContain(`   ${line}\n`);
    });
    /* UNINSTALL-11: the line that takes the console launchers away, run for real under sh in a made-up home */
    it('UNINSTALL-11: removes the launchers that still match the record, leaves and names the others, before the last command', () => {
        const lines = LINUX_UNINSTALL_COMMANDS.split('\n');
        const line = lines.find(l => l.includes('launchers.sha256'));
        expect(line).toBeDefined();
        expect(lines.indexOf(line ?? '')).toBeLessThan(lines.length - 1);
        const home = mkdtempSync(join(tmpdir(), 'gs-uninstall-'));
        try {
            const bin = join(home, '.local/bin');
            mkdirSync(bin, { recursive: true });
            mkdirSync(join(home, '.local/share/gameslate'), { recursive: true });
            const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
            writeFileSync(join(bin, 'one-gameslate'), 'as installed\n');
            writeFileSync(join(bin, 'two-gameslate'), 'changed by the player\n');
            writeFileSync(join(bin, 'two-gameslate.new'), 'the release\n');
            writeFileSync(join(bin, 'other-program'), 'not ours\n');
            writeFileSync(
                join(home, '.local/share/gameslate/launchers.sha256'),
                `${sha('as installed\n')}  one-gameslate\n${sha('what was installed\n')}  two-gameslate\n${sha('gone\n')}  three-gameslate\n`,
            );
            /* a Mac has no sha256sum (Linux's own is what the line runs there): shasum stands in for it */
            const shim = join(home, 'shim');
            mkdirSync(shim);
            writeFileSync(join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', {
                mode: 0o755,
            });
            const out = execFileSync('sh', ['-c', line ?? 'false'], {
                env: { PATH: `${process.env.PATH ?? ''}:${shim}`, HOME: home },
                encoding: 'utf8',
            });
            expect(existsSync(join(bin, 'one-gameslate'))).toBe(false);
            expect(existsSync(join(bin, 'two-gameslate'))).toBe(true);
            expect(existsSync(join(bin, 'two-gameslate.new'))).toBe(true);
            expect(existsSync(join(bin, 'other-program'))).toBe(true);
            expect(out).toContain('left ~/.local/bin/two-gameslate');
            expect(out).not.toContain('one-gameslate');
            expect(out).not.toContain('three-gameslate');
        } finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it('SETTINGS-771: each path is one the installer makes', () => {
        expect(installer).toContain('DATA="$HOME/.local/share/gameslate"');
        expect(installer).toContain('BIN="$HOME/.local/bin"');
        expect(installer).toContain('UNIT_DIR="$HOME/.config/systemd/user"');
        expect(installer).toContain('SERVICE=gameslate.service');
        /* the folder holds the tool that takes the entry out of Steam: it goes only once that worked */
        expect(LINUX_UNINSTALL_COMMANDS.split('\n').at(-1)).toBe(
            '~/.local/share/gameslate/gs-steam-entry shortcut remove && rm -rf ~/.local/share/gameslate',
        );
        expect(installer).toContain('PROGRAM_FILES="gs-steam-entry gs-steam-entry.mjs ');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('disable --now gameslate.service');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('~/.config/systemd/user/gameslate.service');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('~/.local/bin/gameslate');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('rm -rf ~/.local/share/gameslate');
    });
});
