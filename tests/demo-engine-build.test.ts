import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ENGINE_PIN } from '../packages/web/src/demo/engineBuild.js';

/*
 * The engine's build (tools/demo-engine/, DEMO-22): pinned by commit, built twice, the two the
 * same bytes and the pinned ones, with no path of the machine in them. The scripts are run here
 * with stub build scripts, so each rule is seen to fail.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const ENGINE = path.join(ROOT, 'tools/demo-engine');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('the engine build is pinned', () => {
    it('DEMO-22: emsdk and doom-wasm by full commit, Emscripten by one version everywhere', () => {
        const ci = read('tools/demo-engine/ci-build.sh');
        expect(ci).toMatch(/^EMSDK_COMMIT=[0-9a-f]{40}\b/m);
        expect(ci).toMatch(/^DOOM_COMMIT=[0-9a-f]{40}\b/m);
        const version = /^EMSCRIPTEN=(\S+)/m.exec(read('tools/demo-engine/build.sh'))?.[1];
        expect(version).toBe('3.1.74');
        expect(ci).toContain(`emsdk" install ${version}\n`);
        expect(ci).toContain(`emsdk" activate ${version}\n`);
        expect(read('docs/specs/demo-page.md')).toContain(`Emscripten ${version}`);
    });

    /* The page check's engine branch runs only where an engine is built (pages.yml): pull-request CI
     * builds none. Pages failed once (2026-12-19) on a screenshot taken to /dev/null, which
     * Playwright cannot type from its name. Held here, where every pull request runs it. */
    it('DEMO-11: the page check takes its screenshot only when asked for, to a path with an extension', () => {
        const check = read('tools/ui-check-demo-page.mjs');
        expect(check).not.toMatch(/devNull|\/dev\/null/);
        expect(check).toMatch(
            /if \(process\.env\.MABEL_DEMO_SHOT\) \{\s*await [\w.]+\.screenshot\(\{ path: process\.env\.MABEL_DEMO_SHOT \}\)/,
        );
    });

    it("DEMO-04: the page's pin is the two hashes PINNED holds", () => {
        const pinned = read('tools/demo-engine/PINNED');
        expect(ENGINE_PIN).toEqual({
            wasmSha256: /^wasm_sha256=([0-9a-f]{64})$/m.exec(pinned)?.[1],
            jsSha256: /^js_sha256=([0-9a-f]{64})$/m.exec(pinned)?.[1],
        });
    });

    it('DEMO-22: PINNED holds the wasm and the JS glue by full sha256', () => {
        const pinned = read('tools/demo-engine/PINNED');
        expect(pinned).toMatch(/^wasm_sha256=[0-9a-f]{64}$/m);
        expect(pinned).toMatch(/^js_sha256=[0-9a-f]{64}$/m);
        expect(pinned).not.toMatch(/=0{64}$/m);
    });

    /* only CI builds the engine, so without this an edit of the text shows there first: the rename to
     * Mabel changed the text and the path below, and neither was seen until the engine job (#1174) */
    it.skipIf(process.platform === 'win32')(
        'DEMO-45: SOURCE-PINNED holds the SOURCE.txt that build.sh writes for the pinned engine',
        () => {
            const script = read('tools/demo-engine/build.sh');
            const ci = read('tools/demo-engine/ci-build.sh');
            const heredoc = /SOURCE\.txt" (<<TXT\n[\s\S]*?\nTXT\n)/.exec(script)?.[1];
            const written = spawnSync('bash', ['-c', `cat ${heredoc}`], {
                encoding: 'utf8',
                env: {
                    PATH: process.env.PATH,
                    head: /^DOOM_COMMIT=([0-9a-f]{40})/m.exec(ci)?.[1],
                    emsdk_commit: /^EMSDK_COMMIT=([0-9a-f]{40})/m.exec(ci)?.[1],
                    EMSCRIPTEN: /^EMSCRIPTEN=(\S+)/m.exec(script)?.[1],
                    sha: ENGINE_PIN.wasmSha256,
                    js_sha: ENGINE_PIN.jsSha256,
                },
            }).stdout;
            expect(read('tools/demo-engine/SOURCE-PINNED')).toContain(
                `${sha256(written)}  SOURCE.txt\n`,
            );
        },
    );

    it('DEMO-22: both build scripts build the libraries at the one path the pinned wasm holds', () => {
        const paths = ['build.sh', 'build-twice.sh'].map(
            f => /MABEL_ENGINE_CACHE:-([^}]+)\}/.exec(read(`tools/demo-engine/${f}`))?.[1],
        );
        expect(paths[0]).toMatch(/^\/tmp\//);
        expect(paths[1]).toBe(paths[0]);
    });

    it('DEMO-22: the engine workflow runs on a pull request that touches the engine, reads only, and pins every action', () => {
        const text = read('.github/workflows/engine.yml');
        const wf = parse(text) as {
            on: { pull_request: { paths: string[] } } & Record<string, unknown>;
            permissions: unknown;
        };
        expect(Object.keys(wf.on)).toEqual(['pull_request']);
        expect(wf.on.pull_request.paths).toEqual(
            expect.arrayContaining(['tools/demo-engine/**', '.github/workflows/engine.yml']),
        );
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(text).not.toMatch(/\bsecrets\b/);
        for (const m of text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)) {
            expect(m[1]).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
        }
        expect(text).toMatch(/tools\/demo-engine\/ci-build\.sh/);
    });
});

describe.skipIf(process.platform === 'win32')('building twice and comparing', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const tmp = () => {
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-engine-test-'));
        dirs.push(d);
        return d;
    };

    /* a build script that writes `wasm` and `js` (each a function of the call number and the output
     * folder) in the place the real one does */
    function stub(
        dir: string,
        wasm: string,
        js: string,
    ): { script: string; pinned: (w: string, j: string) => string } {
        const script = path.join(dir, 'build-stub.sh');
        fs.writeFileSync(
            script,
            `#!/usr/bin/env bash
set -euo pipefail
out="$2/engine"; mkdir -p "$out"
n=$(cat "${dir}/calls" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "${dir}/calls"
printf '%s' ${wasm} > "$out/websockets-doom.wasm"
printf '%s' ${js} > "$out/websockets-doom.js"
echo "stub build $n"
`,
            { mode: 0o755 },
        );
        const pinned = (w: string, j: string) => {
            const file = path.join(dir, 'PINNED');
            fs.writeFileSync(file, `wasm_sha256=${sha256(w)}\njs_sha256=${sha256(j)}\n`);
            return file;
        };
        return { script, pinned };
    }

    function run(script: string, pinned: string, dir: string) {
        const work = path.join(dir, 'work');
        const out = path.join(dir, 'out');
        fs.mkdirSync(path.join(dir, 'checkout'));
        return spawnSync(
            'bash',
            [path.join(ENGINE, 'build-twice.sh'), script, path.join(dir, 'checkout'), work, out],
            {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    MABEL_ENGINE_PINNED: pinned,
                    MABEL_ENGINE_CACHE: path.join(dir, 'cache'),
                },
            },
        );
    }

    it('DEMO-22: two builds that agree and are the pinned ones leave the engine', () => {
        const dir = tmp();
        const { script, pinned } = stub(dir, "'WASM'", "'JS'");
        const r = run(script, pinned('WASM', 'JS'), dir);
        expect(r.status, r.stderr).toBe(0);
        expect(fs.readFileSync(path.join(dir, 'out/engine/websockets-doom.wasm'), 'utf8')).toBe(
            'WASM',
        );
        expect(fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim()).toBe('2');
        /* runs two builds and their checks as processes: past vitest's 5 s once under load
         * (2026-12-20). The timeout has room for a loaded machine and is not a budget. */
    }, 60_000);

    it('DEMO-22: two builds that differ in the wasm, or in the JS, fail', () => {
        const dir = tmp();
        const wasm = stub(dir, '"WASM$n"', "'JS'");
        const r = run(wasm.script, wasm.pinned('WASM2', 'JS'), dir);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/differ in websockets-doom\.wasm/);
        const dir2 = tmp();
        const js = stub(dir2, "'WASM'", '"JS$n"');
        const r2 = run(js.script, js.pinned('WASM', 'JS2'), dir2);
        expect(r2.status).not.toBe(0);
        expect(r2.stderr).toMatch(/differ in websockets-doom\.js/);
    });

    it('DEMO-22: a build that is not the pinned one fails, and leaves no engine', () => {
        const dir = tmp();
        const { script, pinned } = stub(dir, "'WASM'", "'JS'");
        const r = run(script, pinned('OTHER', 'JS'), dir);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/PINNED has/);
        expect(fs.existsSync(path.join(dir, 'out/engine'))).toBe(false);
    });

    it("DEMO-22: a wasm that holds the build machine's home, work folder or an unlisted /tmp path fails", () => {
        const home = process.env.HOME ?? '';
        expect(home).not.toBe('');
        for (const name of ['home', 'work', 'tmp'] as const) {
            const dir = tmp();
            const written = {
                home: `x ${home} y`,
                work: `x ${path.join(dir, 'work')} y`,
                tmp: 'x /tmp/someone-else/file.c y',
            }[name];
            const { script, pinned } = stub(dir, `'${written}'`, "'JS'");
            const r = run(script, pinned(written, 'JS'), dir);
            expect(r.status, name).not.toBe(0);
            expect(r.stderr, name).toMatch(/contains/);
        }
    });

    it('DEMO-22: the fixed cache path, where SDL records its sources, is allowed', () => {
        const dir = tmp();
        const cache = path.join(dir, 'cache');
        /* a /tmp-looking path is only allowed if it is the cache's: here the cache is under dir */
        const { script, pinned } = stub(dir, `'x ${cache}/ports/a.c y'`, "'JS'");
        const r = run(script, pinned(`x ${cache}/ports/a.c y`, 'JS'), dir);
        expect(r.stderr).not.toMatch(/\/tmp paths/);
    });

    it('DEMO-22: a failing build shows its own output, not just "failed"', () => {
        const dir = tmp();
        const script = path.join(dir, 'broken.sh');
        fs.writeFileSync(
            script,
            '#!/usr/bin/env bash\necho "configure: error: no autoconf" >&2\nexit 3\n',
            {
                mode: 0o755,
            },
        );
        const r = run(script, path.join(dir, 'PINNED'), dir);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/configure: error: no autoconf/);
    });
});

describe.skipIf(process.platform === 'win32')('verifying an engine another job built', () => {
    it('DEMO-22: the pinned files pass, any other bytes fail', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-engine-verify-'));
        try {
            const pinned = path.join(dir, 'PINNED');
            fs.writeFileSync(pinned, `wasm_sha256=${sha256('W')}\njs_sha256=${sha256('J')}\n`);
            const engine = path.join(dir, 'engine');
            fs.mkdirSync(engine);
            fs.writeFileSync(path.join(engine, 'websockets-doom.wasm'), 'W');
            fs.writeFileSync(path.join(engine, 'websockets-doom.js'), 'J');
            const verify = () =>
                spawnSync('bash', [path.join(ENGINE, 'verify-engine.sh'), engine], {
                    encoding: 'utf8',
                    env: { ...process.env, MABEL_ENGINE_PINNED: pinned },
                });
            expect(verify().status).toBe(0);
            fs.writeFileSync(path.join(engine, 'websockets-doom.js'), 'tampered');
            expect(verify().status).not.toBe(0);
            fs.rmSync(path.join(engine, 'websockets-doom.wasm'));
            expect(verify().stderr).toMatch(/is missing/);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
