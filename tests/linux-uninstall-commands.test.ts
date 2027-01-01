import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LINUX_UNINSTALL_COMMANDS } from '../packages/web/src/panels/UninstallLinux.js';
import { RELEASE_FILES } from '../tools/package-release.mjs';

/* three launcher names the release packs: the line names what stays by the shape of those names (UNINSTALL-14) */
const [one = 'none', two = 'none', three = 'none'] = RELEASE_FILES.filter(
    ([, to]) => to.startsWith('bin/') && to !== 'bin/mabel',
).map(([, to]) => to.slice('bin/'.length));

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
            mkdirSync(join(home, '.local/share/mabel'), { recursive: true });
            const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
            writeFileSync(join(bin, one), 'as installed\n');
            writeFileSync(join(bin, two), 'changed by the player\n');
            writeFileSync(join(bin, `${two}.new`), 'the release\n');
            writeFileSync(join(bin, 'other-program'), 'not ours\n');
            writeFileSync(
                join(home, '.local/share/mabel/launchers.sha256'),
                `${sha('as installed\n')}  ${one}\n${sha('what was installed\n')}  ${two}\n${sha('gone\n')}  ${three}\n`,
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
            expect(existsSync(join(bin, one))).toBe(false);
            expect(existsSync(join(bin, two))).toBe(true);
            expect(existsSync(join(bin, `${two}.new`))).toBe(true);
            expect(existsSync(join(bin, 'other-program'))).toBe(true);
            expect(out).toContain(`left ~/.local/bin/${two}\n`);
            expect(out).toContain(`left ~/.local/bin/${two}.new\n`);
            expect(out).not.toContain(one);
            expect(out).not.toContain(three);
            expect(out).not.toContain('other-program');
        } finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it('UNINSTALL-12: a launcher name that is a link stays, even when what it points at matches the record, and is named', () => {
        const line = LINUX_UNINSTALL_COMMANDS.split('\n').find(l => l.includes('launchers.sha256'));
        const home = mkdtempSync(join(tmpdir(), 'gs-uninstall-'));
        try {
            const bin = join(home, '.local/bin');
            mkdirSync(bin, { recursive: true });
            mkdirSync(join(home, '.local/share/mabel'), { recursive: true });
            const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
            writeFileSync(join(home, 'target'), 'as installed\n');
            symlinkSync(join(home, 'target'), join(bin, one));
            writeFileSync(
                join(home, '.local/share/mabel/launchers.sha256'),
                `${sha('as installed\n')}  ${one}\n`,
            );
            const shim = join(home, 'shim');
            mkdirSync(shim);
            writeFileSync(join(shim, 'sha256sum'), '#!/bin/sh\nexec shasum -a 256 "$@"\n', {
                mode: 0o755,
            });
            const out = execFileSync('sh', ['-c', line ?? 'false'], {
                env: { PATH: `${process.env.PATH ?? ''}:${shim}`, HOME: home },
                encoding: 'utf8',
            });
            expect(lstatSync(join(bin, one)).isSymbolicLink()).toBe(true);
            expect(existsSync(join(home, 'target'))).toBe(true);
            expect(out).toContain(`left ~/.local/bin/${one}`);
        } finally {
            rmSync(home, { recursive: true, force: true });
        }
    });

    it('SETTINGS-771: each path is one the installer makes', () => {
        expect(installer).toContain('DATA="$HOME/.local/share/mabel"');
        expect(installer).toContain('BIN="$HOME/.local/bin"');
        expect(installer).toContain('UNIT_DIR="$HOME/.config/systemd/user"');
        expect(installer).toContain('SERVICE=mabel.service');
        /* the folder holds the tool that takes the entry out of Steam: it goes only once that worked */
        expect(LINUX_UNINSTALL_COMMANDS.split('\n').at(-1)).toBe(
            '~/.local/share/mabel/gs-steam-entry shortcut remove && rm -rf ~/.local/share/mabel',
        );
        expect(installer).toContain('PROGRAM_FILES="gs-steam-entry gs-steam-entry.mjs ');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('disable --now mabel.service');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('~/.config/systemd/user/mabel.service');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('~/.local/bin/mabel');
        expect(LINUX_UNINSTALL_COMMANDS).toContain('rm -rf ~/.local/share/mabel');
    });
});
