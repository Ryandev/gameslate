import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
    CHECKOUT_SOURCE,
    copyEngine,
    copyPluginSource,
    parseManifest,
} from '../tools/demo-engine-copy.mjs';

/*
 * The engine step of the demo build (DEMO-04, DEMO-41): what the page job takes from the engine
 * job's folder is only what a hash in the checkout names. Each rule is seen to fail with a job
 * folder that breaks it.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-engine-copy-'));
    dirs.push(d);
    return d;
};
const put = (file: string, content: string | Buffer) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
};

const JOB_ONLY: Record<string, string | Buffer> = {
    'doom-wasm-abc.tar.gz': zlib.gzipSync('the upstream tree'),
    'COPYING.md': 'copying',
    'config.h': 'config',
    'SOURCE.txt': 'the offer',
    'licences/SDL2-LICENSE.txt': 'zlib',
    'notices/deep/NOTICE.txt': 'a file two folders down',
};
const bodyOf = (name: string, bytes: string | Buffer) =>
    name.endsWith('.tar.gz') ? zlib.gunzipSync(Buffer.from(bytes)) : bytes;

/** a checkout's tools/demo-engine and an honest engine job folder to match it */
function fixture() {
    const engineSrc = tmp();
    const jobDir = path.join(tmp(), 'engine');
    const wasm = 'WASM';
    const js = 'JS';
    const info = '{"symbols":{"players":64}}';
    for (const name of CHECKOUT_SOURCE) put(path.join(engineSrc, name), `checkout ${name}`);
    put(
        path.join(engineSrc, 'PINNED'),
        `# pins\nwasm_sha256=${sha(wasm)}\njs_sha256=${sha(js)}\nengine_json_sha256=${sha(info)}\n`,
    );
    put(
        path.join(engineSrc, 'SOURCE-PINNED'),
        `# the job's files\n${Object.entries(JOB_ONLY)
            .map(([name, bytes]) => `${sha(bodyOf(name, bytes))}  ${name}`)
            .join('\n')}\n`,
    );
    put(path.join(jobDir, 'websockets-doom.wasm'), wasm);
    put(path.join(jobDir, 'websockets-doom.js'), js);
    put(path.join(jobDir, 'engine.json'), info);
    put(path.join(jobDir, 'index.html'), '<html>the job’s own page</html>');
    put(path.join(jobDir, 'shell.js'), 'the job shell');
    for (const [name, bytes] of Object.entries(JOB_ONLY))
        put(path.join(jobDir, 'source', name), bytes);
    for (const name of CHECKOUT_SOURCE) put(path.join(jobDir, 'source', name), `JOB ${name}`);
    const to = path.join(tmp(), 'site-engine');
    return { engineSrc, jobDir, to, run: () => copyEngine({ engineSrc, jobDir, to }) };
}
const text = (file: string) => fs.readFileSync(file, 'utf8');

describe('the engine step of the demo build', () => {
    it('DEMO-04: an honest job folder is copied, with the frame and the scripts from the checkout', () => {
        const f = fixture();
        f.run();
        expect(text(path.join(f.to, 'websockets-doom.wasm'))).toBe('WASM');
        expect(text(path.join(f.to, 'engine.json'))).toBe('{"symbols":{"players":64}}');
        expect(text(path.join(f.to, 'source/licences/SDL2-LICENSE.txt'))).toBe('zlib');
        expect(text(path.join(f.to, 'source/build.sh'))).toBe('checkout build.sh');
    });

    it("DEMO-04: the frame's page and its scripts come from the checkout, never from the job", () => {
        const f = fixture();
        f.run();
        expect(text(path.join(f.to, 'index.html'))).toBe('checkout shell.template');
        expect(text(path.join(f.to, 'shell.js'))).toBe('checkout shell.js');
        expect(text(path.join(f.to, 'source/gameslate.patch'))).toBe('checkout gameslate.patch');
    });

    it('DEMO-04: an engine.json that is not the pinned file is refused, even when it names the pinned hashes', () => {
        const f = fixture();
        put(path.join(f.jobDir, 'engine.json'), '{"symbols":{"players":99}}');
        expect(f.run).toThrow(/engine\.json is [0-9a-f]{64}; the pin has/);
    });

    it('DEMO-04: a wasm or JS glue that is not the pinned one is refused', () => {
        for (const name of ['websockets-doom.wasm', 'websockets-doom.js']) {
            const f = fixture();
            put(path.join(f.jobDir, name), 'other');
            expect(f.run, name).toThrow(new RegExp(`${name} is [0-9a-f]{64}`));
        }
    });

    it('DEMO-41: a source file that is not the pinned one is refused, a gzip by what it holds', () => {
        const f = fixture();
        put(path.join(f.jobDir, 'source/config.h'), 'tampered');
        expect(f.run).toThrow(/config\.h is/);
        const g = fixture();
        put(path.join(g.jobDir, 'source/doom-wasm-abc.tar.gz'), zlib.gzipSync('other tree'));
        expect(g.run).toThrow(/doom-wasm-abc\.tar\.gz is/);
        /* the same tree compressed another way is the same pinned bytes */
        const h = fixture();
        put(
            path.join(h.jobDir, 'source/doom-wasm-abc.tar.gz'),
            zlib.gzipSync('the upstream tree', { level: 1 }),
        );
        expect(h.run).not.toThrow();
    });

    it('DEMO-41: a file the pin does not name in source/ is refused, and so is one at the top', () => {
        const f = fixture();
        put(path.join(f.jobDir, 'source/evil.html'), '<script>alert(1)</script>');
        expect(f.run).toThrow(/evil\.html, which SOURCE-PINNED does not name/);
        const g = fixture();
        put(path.join(g.jobDir, 'source/licences/evil.html'), '<script></script>');
        expect(g.run).toThrow(/licences\/evil\.html/);
        const h = fixture();
        put(path.join(h.jobDir, 'evil.html'), '<script></script>');
        expect(h.run).toThrow(/holds evil\.html/);
    });

    it('DEMO-41: a missing pinned file, and a link in place of a file, are refused', () => {
        const f = fixture();
        fs.rmSync(path.join(f.jobDir, 'source/COPYING.md'));
        expect(f.run).toThrow(/not a plain file/);
        const g = fixture();
        const target = path.join(tmp(), 'secret');
        put(target, 'config');
        fs.rmSync(path.join(g.jobDir, 'source/config.h'));
        fs.symlinkSync(target, path.join(g.jobDir, 'source/config.h'));
        expect(g.run).toThrow(/not a plain file/);
    });

    it('DEMO-41: bytes appended after a pinned gzip are refused', () => {
        const f = fixture();
        const name = 'source/doom-wasm-abc.tar.gz';
        put(
            path.join(f.jobDir, name),
            Buffer.concat([zlib.gzipSync('the upstream tree'), Buffer.from('<script>x</script>')]),
        );
        expect(f.run).toThrow();
    });

    it('DEMO-41: SOURCE-PINNED lines that are not "<sha256>  <path>" are refused', () => {
        expect(() => parseManifest('abc  file')).toThrow(/not "<sha256> {2}<path>"/);
    });

    it('DEMO-41: the real pins hold the engine.json and each source file the build leaves, by full sha256', () => {
        const pinned = text(path.join(ROOT, 'tools/demo-engine/PINNED'));
        expect(pinned).toMatch(/^engine_json_sha256=[0-9a-f]{64}$/m);
        const manifest = parseManifest(text(path.join(ROOT, 'tools/demo-engine/SOURCE-PINNED')));
        expect(Object.keys(manifest)).toEqual(
            expect.arrayContaining([
                'SOURCE.txt',
                'config.h',
                'COPYING.md',
                'AUTHORS.md',
                'README.md',
            ]),
        );
        expect(Object.keys(manifest).some(n => /^doom-wasm-[0-9a-f]{40}\.tar\.gz$/.test(n))).toBe(
            true,
        );
        /* the checked-in files the build copies are all there to be taken from the checkout */
        for (const name of CHECKOUT_SOURCE) {
            expect(fs.existsSync(path.join(ROOT, 'tools/demo-engine', name)), name).toBe(true);
        }
        /* build.sh leaves exactly the checkout's files beside the job's own pinned ones */
        const build = text(path.join(ROOT, 'tools/demo-engine/build.sh'));
        for (const name of CHECKOUT_SOURCE) expect(build, name).toContain(name);
    });
});

describe('the plugin source step of the demo build', () => {
    const commit = 'a'.repeat(40);
    const tar = zlib.gzipSync('plugin tree');
    const pinnedText = `source_tar_sha256=${sha('plugin tree')}\n`;
    const setup = (bytes: Buffer, name = `idtech1-plugin-source-${commit}.tar.gz`) => {
        const pluginDir = tmp();
        const sourceDir = tmp();
        put(path.join(pluginDir, name), bytes);
        return {
            pluginDir,
            sourceDir,
            run: () => copyPluginSource({ pluginDir, commit, pinnedText, sourceDir }),
        };
    };

    it('DEMO-41: the archive of the pinned commit, holding the pinned tree, is copied', () => {
        const s = setup(tar);
        s.run();
        expect(fs.readdirSync(s.sourceDir)).toEqual([`idtech1-plugin-source-${commit}.tar.gz`]);
    });

    it('DEMO-41: an archive that holds another tree, or none for the commit, is refused', () => {
        expect(setup(zlib.gzipSync('other tree')).run).toThrow(/the pin has/);
        expect(setup(tar, `idtech1-plugin-source-${'b'.repeat(40)}.tar.gz`).run).toThrow(
            /not a plain file/,
        );
    });

    it('DEMO-41: the real plugin PINNED holds the source archive by full sha256', () => {
        expect(text(path.join(ROOT, 'tools/demo-plugin/PINNED'))).toMatch(
            /^source_tar_sha256=[0-9a-f]{64}$/m,
        );
    });
});
