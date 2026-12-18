import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * koffi's native file, which reads emulators' memory on Windows, is built by this repo from the
 * source yarn.lock pins and published as its own release; koffi's prebuilt binaries never ship
 * (docs/specs/windows-memory.md).
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe("koffi's native file", () => {
    it('WINMEM-09: is installed with its install script off, so nothing prebuilt is put in place', () => {
        const pkg: unknown = JSON.parse(read('package.json'));
        expect(pkg).toMatchObject({ dependenciesMeta: { koffi: { built: false } } });
    });

    it('WINMEM-09: is built from source with MSVC, never with --prebuild, and checked before it is kept', () => {
        const tool = read('tools/build-koffi.mjs');
        expect(tool).toContain("['cnoke.cjs', '-P', '.', '-D', 'src/koffi', '--release']");
        expect(tool).not.toMatch(/'--prebuild'/);
        expect(tool).toContain("CC: 'cl', CXX: 'cl'");
        /* a run from Git Bash: cnoke takes MSYSTEM for MinGW and links node.dll (koffi-v3.5.1's
         * first release run, 2026-12-18) */
        expect(tool).toContain("!== 'MSYSTEM'");
        expect(tool).toContain("the build is koffi's prebuilt file");
        expect(tool).toContain('GetCurrentProcessId');
    });

    it('WINMEM-10: is released by its own tag as a prerelease, built on Windows, published by a job that runs nothing', () => {
        const workflow = read('.github/workflows/koffi-release.yml');
        expect(workflow).toMatch(/tags: \['koffi-v\*'\]/);
        const build = workflow.slice(
            workflow.indexOf('\n  build:'),
            workflow.indexOf('\n  publish:'),
        );
        expect(build).toMatch(/runs-on: windows-latest/);
        expect(build).toContain('node tools/build-koffi.mjs');
        expect(build).toContain('yarn install --immutable');
        /* the tag names the koffi yarn.lock installs */
        expect(build).toContain("require('./node_modules/koffi/package.json').version");
        const publish = workflow.slice(workflow.indexOf('\n  publish:'));
        expect(publish).toMatch(/contents: write/);
        /* never the updater's latest release, which carries the tester's signed build */
        expect(publish).toContain('--prerelease');
        /* the core's own release workflow doesn't run on a koffi tag */
        expect(read('.github/workflows/release.yml')).toMatch(/tags: \['v\*'\]/);
    });

    it("WINMEM-11: the Windows CI job builds it and reads a process through it, then through the zip's", () => {
        const ci = read('.github/workflows/ci.yml');
        const job = ci.slice(ci.indexOf('\n  windows:\n'));
        const order = [
            'node tools/build-koffi.mjs',
            'GAMESLATE_KOFFI_NODE="$RUNNER_TEMP/koffi-ci/koffi.node" yarn vitest run packages/sources/src/windows-kernel32.test.ts',
            'yarn package:windows',
            'node tools/windows-smoke.mjs',
            '$app/koffi.node")" yarn vitest run packages/sources/src/windows-kernel32.test.ts',
        ].map(s => job.indexOf(s));
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
});
