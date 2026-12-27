import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfigFromFile, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { isPermissive } from '../tools/audit-deps.mjs';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';
import { webpLicence } from '../tools/third-party-licences.mjs';
import { ROOT, specifiersOf } from './walk-imports';

/* What is GPL, what is MIT, and the texts that ship (docs/specs/licence.md). */

/* https://www.gnu.org/licenses/gpl-3.0.txt, the same text as GitHub's licence API (2026-12-27) */
const GPL_3_SHA256 = '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986';
const APP_LICENCE = 'GPL-3.0-or-later';

const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');
const licenceField = (dir: string): string | undefined =>
    z
        .object({ license: z.string().optional() })
        .parse(JSON.parse(read(path.join(dir, 'package.json')))).license;

describe("GameSlate's licence", () => {
    it("LICENCE-01: is the FSF's GPL-3 text, and every package of the app says so", () => {
        expect(createHash('sha256').update(read('LICENSE')).digest('hex')).toBe(GPL_3_SHA256);
        const app = fs.readdirSync(path.join(ROOT, 'packages')).filter(name => name !== 'sdk');
        expect(app).toContain('daemon');
        for (const dir of ['.', ...app.map(name => `packages/${name}`)])
            expect({ dir, licence: licenceField(dir) }).toEqual({ dir, licence: APP_LICENCE });
    });

    it('LICENCE-02: the sdk and its template are MIT', () => {
        for (const dir of ['packages/sdk', 'packages/sdk/template']) {
            expect({ dir, licence: licenceField(dir) }).toEqual({ dir, licence: 'MIT' });
            expect(read(`${dir}/LICENSE`)).toMatch(/^MIT License\n/);
        }
    });

    it('LICENCE-01: no rule, lens or skill still calls the app or every plugin MIT', () => {
        const where = ['CLAUDE.md', 'AGENTS.md', '.claude', 'packages/sdk/template'];
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...where],
            { cwd: ROOT, encoding: 'utf8' },
        );
        const guidance = files.split('\n').filter(f => f.endsWith('.md'));
        expect(guidance).toContain('packages/sdk/template/AGENTS.plugin.md');
        const callsItMit =
            /\b(GameSlate|app|core|engine|plugins?|it) (is|are) MIT\b|\b(this|own) MIT code|\| Engine \|[^|]*\| MIT \|/i;
        expect(guidance.filter(f => callsItMit.test(read(f).replace(/\s+/g, ' ')))).toEqual([]);
    });

    it('LICENCE-06: the audit still fails on GPL code, which the exception could not cover', () => {
        for (const id of [APP_LICENCE, 'GPL-3.0-only', 'GPL-2.0-or-later', 'AGPL-3.0-or-later'])
            expect(isPermissive(id), id).toBe(false);
        expect(read('PLUGIN-EXCEPTION.md').replace(/\s+/g, ' ')).toContain(
            "the app takes in no one else's GPL code",
        );
    });
});

/* what packages/sdk/tsconfig.publish.json and package.json's `files` publish */
const SDK = 'packages/sdk/';
const PUBLISHED = /^packages\/sdk\/(src|build|bin|template)\/.*\.(ts|mts|tsx|mjs|js)$/;
const UNPUBLISHED = /^packages\/sdk\/src\/(.*\/)?(testing\/|[^/]*\.test\.ts$)/;
const APP_PACKAGE = /^@gameslate\/(?!sdk(\/|$))/;

/** Every import by which a file the sdk publishes would bring in the app's code. */
function reachesTheApp(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    const files = execFileSync(
        'git',
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', SDK],
        { cwd: root, encoding: 'utf8', env },
    )
        .split('\0')
        .filter(f => PUBLISHED.test(f) && !UNPUBLISHED.test(f))
        .filter(f => fs.existsSync(path.join(root, f)));
    return files.flatMap(file =>
        specifiersOf(fs.readFileSync(path.join(root, file), 'utf8'))
            .filter(spec =>
                spec.startsWith('.')
                    ? !path.posix.join(path.posix.dirname(file), spec).startsWith(SDK)
                    : APP_PACKAGE.test(spec),
            )
            .map(spec => `${file}: ${spec}`),
    );
}

describe('the sdk', () => {
    it("LICENCE-03: publishes nothing that imports the app's code", () => {
        expect(reachesTheApp(ROOT)).toEqual([]);
    });

    it('LICENCE-03: finds one that does, in a new file too', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-licences-'));
        const env = Object.fromEntries(
            Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
        );
        const write = (file: string, text: string): void => {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            fs.writeFileSync(path.join(dir, file), text);
        };
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env });
            const app = "import { a } from '@gameslate/sources';\n";
            write('packages/sdk/src/map/a.ts', "import { b } from '../../../../tools/b.mjs';\n");
            write('packages/sdk/template/plugin/b.ts', app);
            write('packages/sdk/src/map/ok.ts', "import '../b.js';\nimport '@gameslate/sdk';\n");
            write('packages/sdk/src/map/a.test.ts', app);
            write('packages/sdk/src/host/testing/fake.ts', app);
            expect(reachesTheApp(dir, env).sort()).toEqual([
                'packages/sdk/src/map/a.ts: ../../../../tools/b.mjs',
                'packages/sdk/template/plugin/b.ts: @gameslate/sources',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

/** The text files a web build in `mode` writes from its config's own licence plugin. */
async function licenceFilesOf(mode: string): Promise<Map<string, unknown>> {
    const web = path.join(ROOT, 'packages/web');
    const loaded = await loadConfigFromFile(
        { command: 'build', mode },
        path.join(web, 'vite.config.ts'),
        web,
    );
    const plugins = (loaded?.config.plugins ?? []).flat() as Plugin[];
    const plugin = plugins.find(p => p.name === 'gameslate-own-licence');
    const written = new Map<string, unknown>();
    const emitFile = (file: { fileName: string; source: unknown }): void => {
        written.set(file.fileName, file.source);
    };
    (plugin?.generateBundle as (this: unknown) => void).call({ emitFile });
    return written;
}

describe('what we ship', () => {
    it('LICENCE-04: carries the GPL and the plugin exception, on Linux and on Windows', () => {
        for (const files of [RELEASE_FILES, TESTER_FILES])
            for (const name of ['LICENSE', 'PLUGIN-EXCEPTION.md'])
                expect(files).toContainEqual([name, name]);
    });

    it("LICENCE-07: the image writer's licence names libwebp's too", () => {
        expect(webpLicence(ROOT)).toContain('Apache License');
        expect(webpLicence(ROOT)).toMatch(/Copyright \(c\) 2010, Google Inc\./);
    });

    /* loads the config through esbuild: room, not a budget */
    it.each(['production', 'demo'])(
        'LICENCE-04: the web app built for %s carries both, as text',
        async mode => {
            expect(await licenceFilesOf(mode)).toEqual(
                new Map([
                    ['LICENSE.txt', read('LICENSE')],
                    ['PLUGIN-EXCEPTION.txt', read('PLUGIN-EXCEPTION.md')],
                ]),
            );
        },
        60_000,
    );
});
