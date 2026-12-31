import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, loadConfigFromFile, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PAD_IDS } from '@mabelguide/sdk';
import { isPermissive } from '../tools/audit-deps.mjs';
import { RELEASE_FILES } from '../tools/package-release.mjs';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';
import { exeStrings } from '../tools/windows-exe.mjs';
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

describe("Mabel's licence", () => {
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
            /\b(Mabel|app|core|engine|plugins?|it) (is|are) MIT\b|\b(this|own) MIT code|\| Engine \|[^|]*\| MIT \|/i;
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
const APP_PACKAGE = /^@mabelguide\/(?!sdk(\/|$))/;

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
            const app = "import { a } from '@mabelguide/sources';\n";
            write('packages/sdk/src/map/a.ts', "import { b } from '../../../../tools/b.mjs';\n");
            write('packages/sdk/template/plugin/b.ts', app);
            write('packages/sdk/src/map/ok.ts', "import '../b.js';\nimport '@mabelguide/sdk';\n");
            write('packages/sdk/src/map/a.test.ts', app);
            write('packages/sdk/src/host/testing/fake.ts', app);
            expect(reachesTheApp(dir, env).sort()).toEqual([
                'packages/sdk/src/map/a.ts: ../../../../tools/b.mjs',
                'packages/sdk/template/plugin/b.ts: @mabelguide/sources',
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
    const plugin = plugins.find(p => p.name === 'mabel-own-licence');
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

    it("LICENCE-04: an updated Windows install has both in app, where the exe's copyright line points", () => {
        /* an update replaces app alone: everything outside it is as the first zip left it */
        const inApp = TESTER_FILES.filter(([, to]) => to.startsWith('app/'));
        for (const name of ['LICENSE', 'PLUGIN-EXCEPTION.md'])
            expect(inApp).toContainEqual([name, `app/${name}`]);
        const named = /\((.+)\)$/.exec(exeStrings('2.5.0', 'v24.0.0').LegalCopyright ?? '')?.[1];
        expect(inApp).toContainEqual(['LICENSE', named?.replaceAll('\\', '/')]);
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
                    ['THIRD_PARTY_NOTICES.txt', read('THIRD_PARTY_NOTICES.md')],
                ]),
            );
        },
        60_000,
    );
});

/* a derived file's credit: the comment bundlers keep (packages/drive's are no part of the web app) */
const CREDIT = /^\/\*! Derived from (.+?) \(/m;
const PAD = 'packages/sdk/src/pads/n64.ts';

describe('work by others in what we ship', () => {
    it.each(['production', 'demo'])(
        'LICENCE-08: a text in the web app built for %s names every work the notices name',
        async mode => {
            const works = [...read('THIRD_PARTY_NOTICES.md').matchAll(/^## (.+)$/gm)].map(
                m => m[1],
            );
            expect(works.length).toBeGreaterThan(3);
            const shipped = [...(await licenceFilesOf(mode)).values()].map(String).join('\n');
            expect(works.filter(work => !shipped.includes(`## ${work}\n`))).toEqual([]);
            const author = CREDIT.exec(read(PAD))?.[1]?.split("'")[0];
            expect(author).toBe('LambBrainz');
            expect(shipped).toContain(author);
        },
        60_000,
    );

    it('PADREF-11: every pad names its source, and the notices name every pad', () => {
        const notices = read('THIRD_PARTY_NOTICES.md');
        for (const id of PAD_IDS) {
            const source = /THIRD_PARTY_NOTICES\.md/.exec(read(`packages/sdk/src/pads/${id}.ts`));
            expect(source, `${id}'s file names no source`).not.toBeNull();
            expect(notices, `the notices leave out ${id}`).toMatch(new RegExp(`[\`/]${id}\\.ts\``));
        }
        /* the one other licence that asks for its author's name wherever the outline goes */
        expect(CREDIT.exec(read('packages/sdk/src/pads/ps.ts'))?.[1]).toContain('Tokyoship');
        expect(read('packages/sdk/THIRD_PARTY_NOTICES.md')).toContain('licenses/by/3.0/');
    });

    /* a real bundle, minified: room, not a budget */
    it("LICENCE-08: the traced pad's credit stays in a minified bundle that holds its outline", async () => {
        const built = await build({
            configFile: false,
            logLevel: 'silent',
            build: {
                write: false,
                minify: 'esbuild',
                lib: { entry: path.join(ROOT, PAD), formats: ['es'], fileName: 'pad' },
            },
        });
        const code = JSON.stringify(built);
        expect(code).toContain('M200 30C185.2 30');
        expect(code).toContain('https://www.thingiverse.com/thing:5859650');
    }, 60_000);

    it("LICENCE-08: the sdk's npm package carries the notices its credit names", () => {
        const { files } = z
            .object({ files: z.array(z.string()) })
            .parse(JSON.parse(read('packages/sdk/package.json')));
        expect(files).toContain('THIRD_PARTY_NOTICES.md');
        expect(read(PAD)).toContain('see THIRD_PARTY_NOTICES.md in @mabelguide/sdk */');
        /* the same section as the app's own notices: a copy that must exist, as npm takes only the
         * sdk's folder */
        const section = /^## LambBrainz[\s\S]*?(?=\n## |$(?![\s\S]))/m;
        const own = section.exec(read('packages/sdk/THIRD_PARTY_NOTICES.md'))?.[0].trim();
        expect(own).toContain('thing:5859650');
        expect(section.exec(read('THIRD_PARTY_NOTICES.md'))?.[0].trim()).toBe(own);
    });
});
