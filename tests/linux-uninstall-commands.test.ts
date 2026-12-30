import { readFileSync } from 'node:fs';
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
