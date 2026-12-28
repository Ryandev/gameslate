import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PRODUCT_NAME as TOOLS_NAME } from '../tools/brand.mjs';
import { PRODUCT_NAME as DAEMON_NAME } from '../packages/daemon/src/brand.js';
import { HOME_SCREEN_NAME, PRODUCT_NAME as WEB_NAME } from '../packages/web/src/brand.js';

/*
 * The product's display name is written once per package that shows it (docs/specs/display-name.md,
 * #904). A file that can't import it (the page, the manifest, the installer script) is held equal
 * by a test; the files below, where the name is a title, a label or a heading, may not spell it.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The files where a person sees the name; each reads it from its package's brand module. */
export const NAMED_PLACES = [
    'packages/web/src/panels/ShellChrome.tsx',
    'packages/web/src/panels/AboutSection.tsx',
    'packages/web/src/panels/SettingsPage.tsx',
    'packages/web/src/hooks/useLocationInfo.ts',
    'packages/daemon/src/tray/menu.ts',
    'packages/daemon/src/tray/tray.ts',
    'packages/daemon/src/tray/window.ts',
    'packages/daemon/src/tls/landing-page.ts',
    'packages/daemon/src/tls/landing-routes.ts',
    'packages/daemon/src/tls/certificate-store.ts',
    'packages/daemon/src/pairing/reset-page.ts',
    'packages/daemon/src/cli/announce.ts',
    'tools/site/shell.mjs',
];

/**
 * What a listed file may still spell, each with its reason: the name as an identifier part
 * (`GameSlateDaemon`), a file name (`GameSlate.cmd`, `GameSlate-1.2.3-windows.zip`) or a comment.
 * A line that is only a comment is skipped as a whole.
 */
const ALLOWED = [
    { pattern: /GameSlate(?=[A-Za-z0-9])/g, reason: 'part of an identifier (GameSlateDaemon)' },
    { pattern: /GameSlate(?=\.(?:cmd|exe|log))/g, reason: 'a file name (GameSlate.cmd)' },
    {
        pattern: /GameSlate(?=-)/g,
        reason: 'a file or folder name (GameSlate-<version>-windows.zip)',
    },
    { pattern: /[./\\-]GameSlate/g, reason: 'the end of a path, import or name' },
];

const isCommentLine = (line: string) => /^\s*(\/\*|\*|\/\/)/.test(line);

/** `line: text` of each line that spells the display name where it must not. */
export function hardCodedNames(source: string): string[] {
    return source.split('\n').flatMap((line, i) => {
        if (isCommentLine(line)) return [];
        const rest = ALLOWED.reduce((text, a) => text.replace(a.pattern, ''), line);
        return rest.includes('GameSlate') ? [`${i + 1}: ${line.trim()}`] : [];
    });
}

describe('the display name', () => {
    it('BRAND-01, BRAND-05: the web page and manifest carry the home screen’s name', () => {
        expect(read('packages/web/index.html')).toContain(`<title>${HOME_SCREEN_NAME}</title>`);
        const manifest = z
            .object({ name: z.string(), short_name: z.string() })
            .parse(JSON.parse(read('packages/web/public/manifest.webmanifest')));
        expect([manifest.short_name, manifest.name]).toEqual([HOME_SCREEN_NAME, HOME_SCREEN_NAME]);
    });

    it('BRAND-02: the daemon says the same name as the web app', () => {
        expect(DAEMON_NAME).toBe(WEB_NAME);
    });

    it('BRAND-03: the tools say the same name, and the installer script is held equal', () => {
        expect(TOOLS_NAME).toBe(WEB_NAME);
        const iss = read('deploy/windows/GameSlate.iss').split('\n');
        for (const line of [
            `AppName=${TOOLS_NAME}`,
            `AppPublisher=${TOOLS_NAME}`,
            `UninstallDisplayName=${TOOLS_NAME}`,
            `WelcomeLabel1=Install ${TOOLS_NAME}`,
        ])
            expect(iss).toContain(line);
    });

    it('BRAND-04: the guard sees a hard-coded name and passes the allowed spellings', () => {
        expect(hardCodedNames(`const t = 'GameSlate settings';`)).toHaveLength(1);
        expect(hardCodedNames('x = `Open GameSlate`;')).toHaveLength(1);
        expect(hardCodedNames('import { GameSlateDaemon } from "../server.js";')).toEqual([]);
        expect(hardCodedNames('const f = "GameSlate.cmd";')).toEqual([]);
        expect(hardCodedNames(' * GameSlate is a comment')).toEqual([]);
        expect(hardCodedNames('const z = `GameSlate-${v}-windows.zip`;')).toEqual([]);
    });

    it('BRAND-04: no listed file spells the display name', () => {
        /* tracked files and the new ones git doesn't ignore, as testing.md asks of a scan */
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...NAMED_PLACES],
            { cwd: ROOT, encoding: 'utf8', env: {} },
        )
            .split('\n')
            .filter(Boolean);
        expect(files.sort()).toEqual([...NAMED_PLACES].sort());
        const found = files.flatMap(file => hardCodedNames(read(file)).map(l => `${file}:${l}`));
        expect(found).toEqual([]);
    });
});
