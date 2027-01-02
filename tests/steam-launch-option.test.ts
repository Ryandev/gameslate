import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OUTSIDE_STEAM_HINT } from '../packages/daemon/src/attach/linux-command-line.js';
import { OUTSIDE_STEAM_LINE, STEAM_LAUNCH_LINE } from '../packages/web/src/banners/NoGameSteps.js';

/* where a player copies a line from: the app, the installer, the site and the guides to both */
const COPIED_FROM = [
    'packages/web/src/**/*.tsx',
    'packages/web/src/**/*.ts',
    'packages/daemon/src/attach/direct-attach.ts',
    'packages/daemon/src/attach/linux-command-line.ts',
    'deploy/linux/*.sh',
    'deploy/linux/*.mjs',
    'tools/site/*.mjs',
    'README.md',
    'docs/install-linux-manual.md',
    ':!*.test.ts',
    ':!*.test.tsx',
];
/* a code comment is read by nobody who plays */
const COMMENT = /^\s*(?:\/?\*|\/\/|#(?!#))/;

/* SHELL-71: the line the no-game page shows is the one the daemon's notice gives and the manual says */
describe('the Steam launch option', () => {
    it('SHELL-71: the page shows the daemon’s STEAM_LAUNCH_OPTION and the manual’s line', () => {
        const daemon = readFileSync('packages/daemon/src/attach/direct-attach.ts', 'utf8');
        expect(daemon).toContain(`STEAM_LAUNCH_OPTION = '${STEAM_LAUNCH_LINE}'`);
        const manual = readFileSync('docs/install-linux-manual.md', 'utf8');
        expect(manual).toContain(`\`${STEAM_LAUNCH_LINE}\``);
    });

    it('SHELL-84, LINUXINSTALL-79: the line for a terminal is the same in the page, the notice, the installer, the manual and the site, and never the short form', () => {
        expect(OUTSIDE_STEAM_HINT).toContain(`type ${OUTSIDE_STEAM_LINE} in a terminal`);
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
            readFileSync(file, 'utf8')
                .split('\n')
                .filter(
                    line =>
                        /(?<![\w/])mabel (?:run|status|pairing|certificate)\b/.test(line) &&
                        !COMMENT.test(line),
                )
                .map(line => `${file}: ${line.trim()}`),
        );
        expect(files.length).toBeGreaterThan(5);
        expect(short).toEqual([]);
    });
});
