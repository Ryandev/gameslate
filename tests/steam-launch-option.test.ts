import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { osFor } from '@mabelguide/sources';
import { MABEL_COMMAND } from '../packages/web/src/settings/mabel-command.js';
import { OUTSIDE_STEAM_LINE, STEAM_LAUNCH_LINE } from '../packages/web/src/banners/NoGameSteps.js';

/* where a player copies a line from: the app, the installer, the site and the guides to both */
const COPIED_FROM = [
    /* a pathspec's `*` crosses folders; a double star between folders needs one and skips the top files */
    'packages/web/src/*.tsx',
    'packages/web/src/*.ts',
    /* what the PC prints on a terminal: usage texts, hints and errors, said on Linux or on Windows (LINUXINSTALL-80) */
    'packages/daemon/src/*.ts',
    'packages/sdk/src/*.ts',
    /* the page a factory reset opens, which the PC draws itself */
    'packages/daemon/src/pairing/reset-page.ts',
    'deploy/linux/*.sh',
    'deploy/linux/*.mjs',
    'tools/site/*.mjs',
    'README.md',
    'docs/install-linux-manual.md',
    ':!*.test.ts',
    ':!*.test.tsx',
];
/* a code comment is read by nobody who plays */
/* any command at all, whatever follows its name (#1618 listed four, and a page showed a fifth); only the
 * installer's own "the mabel command" is no line to type, and `mabel run:` is the label the launch wrapper
 * puts before what it says, which nobody copies. The product's name has its capital. */
const BARE_COMMAND = /(?<![\w/.@-])mabel(?=\s+(?!command\b|run:)[\w<{$%-])/g;
const bareCommandsIn = (text: string) =>
    [...text.matchAll(BARE_COMMAND)]
        .map(({ index }) => text.slice(text.lastIndexOf('\n', index) + 1).split('\n')[0] ?? '')
        .filter(line => !COMMENT.test(line));
const COMMENT = /^\s*(?:\/?\*|\/\/|#(?!#))/;

/* SHELL-71: the line the no-game page shows is the one the daemon's notice gives and the manual says */
describe('the Steam launch option', () => {
    it('SHELL-71: the page shows the daemon’s STEAM_LAUNCH_OPTION and the manual’s line', () => {
        const daemon = readFileSync('packages/daemon/src/attach/direct-attach.ts', 'utf8');
        expect(daemon).toContain(`STEAM_LAUNCH_OPTION = '${STEAM_LAUNCH_LINE}'`);
        const manual = readFileSync('docs/install-linux-manual.md', 'utf8');
        expect(manual).toContain(`\`${STEAM_LAUNCH_LINE}\``);
    });

    it('SHELL-84, LINUXINSTALL-79: the line for a terminal is the same in the page, the installer, the manual and the site, and never the short form', () => {
        for (const file of [
            'deploy/linux/install-release.sh',
            'docs/install-linux-manual.md',
            'tools/site/faq.mjs',
        ])
            expect(readFileSync(file, 'utf8'), file).toContain(OUTSIDE_STEAM_LINE);
    });

    it('LINUXINSTALL-79: nothing a player copies names a `mabel` command without its folder, which a fresh install has not on the path', () => {
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard', ...COPIED_FROM],
            { encoding: 'utf8' },
        )
            .trim()
            .split('\n');
        const short = files.flatMap(file =>
            bareCommandsIn(readFileSync(file, 'utf8')).map(line => `${file}: ${line.trim()}`),
        );
        expect(files.length).toBeGreaterThan(5);
        expect(short).toEqual([]);
    });

    it('LINUXINSTALL-80: the page’s command and the one the PC says on Linux are the same', () => {
        expect(MABEL_COMMAND).toBe(osFor('linux').mabelCommand());
    });

    it.each([
        'with: mabel extract-assets {gameId}',
        "'mabel anything-new'",
        '`mabel ${command}`',
        'Run mabel\n            <b>x</b>',
        'mabel --help',
    ])('LINUXINSTALL-79: a command of any name is seen without its folder: %s', text => {
        expect(bareCommandsIn(text)).toHaveLength(1);
        expect(bareCommandsIn(text.replace('mabel', '~/.local/bin/mabel'))).toEqual([]);
        expect(bareCommandsIn(text.replace('mabel', 'Mabel'))).toEqual([]);
    });
});
