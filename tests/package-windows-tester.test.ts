import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    checkSha256,
    crlf,
    koffiLicence,
    koffiUrl,
    nodeUrl,
    readKoffiPin,
    readNodePin,
    readZip,
    sha256Of,
    indexIds,
    TESTER_FILES,
    testerEntries,
    zipChoiceFile,
    zipEntries,
} from '../tools/package-windows-tester.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const PIN = readNodePin(fs.readFileSync(path.join(repoRoot, 'deploy/windows/node.json'), 'utf8'));
const INSTALLED_KOFFI: unknown = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'node_modules/koffi/package.json'), 'utf8'),
);
const KOFFI_VERSION =
    typeof INSTALLED_KOFFI === 'object' &&
    INSTALLED_KOFFI !== null &&
    'version' in INSTALLED_KOFFI &&
    typeof INSTALLED_KOFFI.version === 'string'
        ? INSTALLED_KOFFI.version
        : 'missing';
const KOFFI_NODE = Buffer.from('koffi.node built by CI');
/* a pin for the made-up koffi.node above */
const KOFFI = {
    pin: {
        version: KOFFI_VERSION,
        release: KOFFI_VERSION,
        file: `koffi-${KOFFI_VERSION}-win32-x64.node`,
        sha256: sha256Of(KOFFI_NODE),
    },
    node: KOFFI_NODE,
    licence: Buffer.from('MIT'),
};

const EXE = Buffer.from('GameSlate.exe built by seaExe');
const IDS = ['alpha', 'beta'];

/* a made-up Node release zip, laid out as nodejs.org's */
function nodeZip(pin = PIN, skip: string[] = []): Buffer {
    const base = pin.file.replace(/\.zip$/, '');
    return zipEntries(
        ['node.exe', 'LICENSE', 'npm.cmd']
            .filter(f => !skip.includes(f))
            .map(f => ({ name: `${base}/${f}`, data: Buffer.from(`node ${f}`) })),
    );
}

/* a built tree with every file the zip takes, each holding its own name */
function builtTree(skip: string[] = []): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wintester-'));
    for (const [from] of TESTER_FILES) {
        if (skip.includes(from)) continue;
        const isFolder = from === 'packages/web/dist';
        const target = isFolder ? path.join(root, from, 'sub', 'index.txt') : path.join(root, from);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, `${from}\nline two\n`);
    }
    return root;
}

describe('readNodePin', () => {
    it("WINDOWS-11: the committed pin is Node 24's win-x64 zip with a sha256", () => {
        expect(PIN.version).toMatch(/^v24\.\d+\.\d+$/);
        expect(nodeUrl(PIN)).toBe(
            `https://nodejs.org/dist/${PIN.version}/node-${PIN.version}-win-x64.zip`,
        );
    });

    it('WINDOWS-11: refuses another major, another file or a sha256 that isn’t one', () => {
        const ok = {
            version: 'v24.1.0',
            file: 'node-v24.1.0-win-x64.zip',
            sha256: 'a'.repeat(64),
            linux: { file: 'node-v24.1.0-linux-x64.tar.gz', sha256: 'b'.repeat(64) },
        };
        expect(readNodePin(JSON.stringify(ok))).toEqual(ok);
        expect(() => readNodePin(JSON.stringify({ ...ok, version: 'v22.1.0' }))).toThrow(/v24/);
        expect(() =>
            readNodePin(JSON.stringify({ ...ok, file: 'node-v24.1.0-win-x86.zip' })),
        ).toThrow(/win-x64/);
        expect(() => readNodePin(JSON.stringify({ ...ok, sha256: 'A'.repeat(64) }))).toThrow(
            /sha256/,
        );
    });

    it("WINDOWS-28: refuses a pin without the same version's linux-x64 tarball and its sha256", () => {
        const ok = {
            version: 'v24.1.0',
            file: 'node-v24.1.0-win-x64.zip',
            sha256: 'a'.repeat(64),
            linux: { file: 'node-v24.1.0-linux-x64.tar.gz', sha256: 'b'.repeat(64) },
        };
        const without = { version: ok.version, file: ok.file, sha256: ok.sha256 };
        expect(() => readNodePin(JSON.stringify(without))).toThrow(/linux\.file/);
        expect(() =>
            readNodePin(
                JSON.stringify({
                    ...ok,
                    linux: { ...ok.linux, file: 'node-v24.2.0-linux-x64.tar.gz' },
                }),
            ),
        ).toThrow(/linux\.file must be node-v24\.1\.0-linux-x64\.tar\.gz/);
        expect(() =>
            readNodePin(JSON.stringify({ ...ok, linux: { ...ok.linux, sha256: 'b' } })),
        ).toThrow(/linux\.sha256/);
    });
});

describe('checkSha256', () => {
    it('WINDOWS-11: a download that differs from the pin is refused', () => {
        const bytes = Buffer.from('node');
        const pin = { ...PIN, sha256: sha256Of(bytes) };
        expect(() => checkSha256(bytes, pin)).not.toThrow();
        expect(() => checkSha256(Buffer.from('nodf'), pin)).toThrow(/not the pinned .*: refused/);
    });
});

describe('zipEntries and readZip', () => {
    it('WINDOWS-12: what goes in comes out, stored or deflated, the same bytes for the same tree', () => {
        const entries = [
            { name: 'a/b.txt', data: Buffer.from('x'.repeat(1000)) },
            { name: 'a/tiny', data: Buffer.from('y') },
            { name: 'a/ü.txt', data: Buffer.from([0, 1, 2, 255]) },
        ];
        const zip = zipEntries(entries);
        const back = readZip(zip);
        expect([...back.keys()]).toEqual(['a/b.txt', 'a/tiny', 'a/ü.txt']);
        for (const e of entries) expect(back.get(e.name)).toEqual(e.data);
        expect(zipEntries(entries)).toEqual(zip);
        expect(zip.length).toBeLessThan(1000);
    });

    it('refuses a zip whose data was changed', () => {
        const zip = zipEntries([{ name: 'f', data: Buffer.from('abc') }]);
        const bad = Buffer.from(zip);
        bad[30 + 1] = 'X'.charCodeAt(0);
        expect(() => readZip(bad)).toThrow(/CRC/);
    });
});

describe('testerEntries', () => {
    it('WINDOWS-12, WINDOWS-21, TRAY-10, PLUGINS-69: the bundle, web app, launcher, setup and its .cmd, README, licences and Node, in one folder', () => {
        const entries = testerEntries(
            builtTree(),
            'GameSlate-9.9.9',
            { zip: nodeZip(), pin: PIN, exe: EXE },
            { koffi: KOFFI, pluginIds: IDS },
        );
        const names = entries.map(e => e.name);
        /* the build in app\, which an update replaces whole; the launcher beside it (UPDATES-16) */
        for (const n of [
            'app/gameslate.mjs',
            'app/quickjs.wasm',
            'app/webp_enc.wasm',
            'app/THIRD_PARTY_LICENSES.txt',
            'app/web/sub/index.txt',
            'GameSlate.cmd',
            'Setup-GameSlate.ps1',
            'Setup-GameSlate.cmd',
            'README-tester.txt',
            'LICENSE',
            'PLUGIN-EXCEPTION.md',
            'app/LICENSE',
            'app/PLUGIN-EXCEPTION.md',
            /* WINDOWS-27: Node made into GameSlate's own program, its licence beside it */
            'app/GameSlate.exe',
            'app/node.LICENSE',
            /* WINMEM-10: beside the bundle, with its licence */
            'app/koffi.node',
            'app/koffi.LICENSE',
            /* TRAY-10: the tray's icon, beside the bundle */
            'app/gameslate.ico',
        ])
            expect(names).toContain(`GameSlate-9.9.9/${n}`);
        expect(names.every(n => n.startsWith('GameSlate-9.9.9/'))).toBe(true);
        /* PLUGINS-69: no plugin folder (the maintainer, 2026-12-25 and 2026-12-28, #547) */
        expect(names.filter(n => /\/plugins(\/|$)/.test(n))).toEqual([]);
        expect(TESTER_FILES.map(([from]) => from)).not.toContain('dist/plugins');
        /* nothing else of Node's zip: no node.exe beside GameSlate.exe, no npm */
        expect(names.filter(n => /node\.exe|npm|\/node\//.test(n))).toEqual([]);
        const text = (n: string) =>
            entries.find(e => e.name === `GameSlate-9.9.9/${n}`)?.data.toString();
        /* Windows' own tools get Windows line endings; the bundle's files go as built */
        expect(text('GameSlate.cmd')).toBe('deploy/windows/GameSlate.cmd\r\nline two\r\n');
        expect(text('Setup-GameSlate.cmd')).toBe(
            'deploy/windows/Setup-GameSlate.cmd\r\nline two\r\n',
        );
        expect(text('README-tester.txt')).toBe('deploy/windows/README-tester.md\r\nline two\r\n');
        expect(text('app/web/sub/index.txt')).toBe('packages/web/dist\nline two\n');
        expect(text('app/GameSlate.exe')).toBe('GameSlate.exe built by seaExe');
        expect(text('app/node.LICENSE')).toBe('node LICENSE');
    });

    it("PLUGINS-85: the zip carries its own plugins-wanted.json beside app/, naming every id of the index, marked as the zip's", () => {
        const entries = testerEntries(
            builtTree(),
            'GameSlate-9.9.9',
            { zip: nodeZip(), pin: PIN, exe: EXE },
            { koffi: KOFFI, pluginIds: IDS },
        );
        const file = entries.find(e => e.name === 'GameSlate-9.9.9/plugins-wanted.json');
        expect(file).toBeDefined();
        const body: unknown = JSON.parse(file?.data.toString() ?? 'null');
        expect(body).toMatchObject({ ids: IDS, fromZip: true });
        expect(body).toHaveProperty('installId', expect.stringMatching(/^[A-Za-z0-9._-]{1,64}$/));
        /* the same ids give the same file (a reproducible zip), other ids another */
        expect(zipChoiceFile(IDS)).toEqual(zipChoiceFile(IDS));
        expect(zipChoiceFile(['gamma'])).not.toEqual(zipChoiceFile(IDS));
    });

    it("PLUGINS-85: indexIds reads the ids of the tree's own index, and it holds some", () => {
        const ids = indexIds(repoRoot);
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('WINDOWS-12: a missing piece stops the build, naming it', () => {
        expect(() =>
            testerEntries(
                builtTree(['dist/gameslate.mjs', 'deploy/windows/README-tester.md']),
                'G',
                { zip: nodeZip(), pin: PIN, exe: EXE },
                { koffi: KOFFI, pluginIds: IDS },
            ),
        ).toThrow(/^not built: dist\/gameslate\.mjs, deploy\/windows\/README-tester\.md/);
        expect(() =>
            testerEntries(
                builtTree(),
                'G',
                { zip: nodeZip(PIN, ['LICENSE']), pin: PIN, exe: EXE },
                { koffi: KOFFI, pluginIds: IDS },
            ),
        ).toThrow(/has no node-v24.*\/LICENSE/);
    });

    it('turns line endings into Windows ones once', () => {
        expect(crlf('a\nb\r\nc\n')).toBe('a\r\nb\r\nc\r\n');
    });
});

describe("koffi's pin (WINMEM-10)", () => {
    it('WINMEM-10: the committed pin is the koffi yarn.lock installs, from our own release, with a sha256', () => {
        const pin = readKoffiPin(
            fs.readFileSync(path.join(repoRoot, 'deploy/windows/koffi.json'), 'utf8'),
            KOFFI_VERSION,
        );
        expect(pin.release).toMatch(
            new RegExp(`^${KOFFI_VERSION.replaceAll('.', '\\.')}(-([2-9]|[1-9]\\d+))?$`),
        );
        expect(pin.file).toBe(`koffi-${pin.release}-win32-x64.node`);
        expect(koffiUrl(pin)).toBe(
            `https://github.com/Ryandev/gameslate/releases/download/koffi-v${pin.release}/koffi-${pin.release}-win32-x64.node`,
        );
    });

    it('WINMEM-10: refuses a pin of another version than yarn.lock installs, another file or no sha256', () => {
        const good = {
            version: '3.5.1',
            file: 'koffi-3.5.1-win32-x64.node',
            sha256: 'a'.repeat(64),
        };
        const text = (over: object) => JSON.stringify({ ...good, ...over });
        expect(readKoffiPin(text({}), '3.5.1')).toEqual({ ...good, release: '3.5.1' });
        expect(() => readKoffiPin(text({}), '3.6.0')).toThrow(
            'koffi.json pins koffi 3.5.1, but yarn.lock installs 3.6.0',
        );
        expect(() => readKoffiPin(text({ file: 'koffi.node' }), '3.5.1')).toThrow(
            'koffi.json: file must be koffi-3.5.1-win32-x64.node',
        );
        expect(() => readKoffiPin(text({ sha256: 'abc' }), '3.5.1')).toThrow(
            'koffi.json: sha256 must be 64',
        );
    });

    it('WINMEM-13: a later build of the same koffi is its own release, koffi-vX.Y.Z-N, and its own file', () => {
        const rebuilt = {
            version: '3.5.1',
            rebuild: 2,
            file: 'koffi-3.5.1-2-win32-x64.node',
            sha256: 'a'.repeat(64),
        };
        const text = (over: object) => JSON.stringify({ ...rebuilt, ...over });
        const pin = readKoffiPin(text({}), '3.5.1');
        expect(pin).toEqual({
            version: '3.5.1',
            release: '3.5.1-2',
            file: 'koffi-3.5.1-2-win32-x64.node',
            sha256: 'a'.repeat(64),
        });
        expect(koffiUrl(pin)).toBe(
            'https://github.com/Ryandev/gameslate/releases/download/koffi-v3.5.1-2/koffi-3.5.1-2-win32-x64.node',
        );
        /* the first build's file name would meet a cached first build, and be refused by sha256 */
        expect(() => readKoffiPin(text({ file: 'koffi-3.5.1-win32-x64.node' }), '3.5.1')).toThrow(
            'koffi.json: file must be koffi-3.5.1-2-win32-x64.node',
        );
        for (const rebuild of [1, 0, 2.5, '2'])
            expect(() => readKoffiPin(text({ rebuild }), '3.5.1')).toThrow(
                /rebuild must be a whole number from 2/,
            );
    });

    it('WINMEM-10: a koffi.node that differs from its pin stops the build', () => {
        const other = { ...KOFFI, node: Buffer.from('a prebuilt koffi.node') };
        expect(() =>
            testerEntries(
                builtTree(),
                'G',
                { zip: nodeZip(), pin: PIN, exe: EXE },
                { koffi: other, pluginIds: IDS },
            ),
        ).toThrow(/koffi-.*-win32-x64\.node has sha256 [0-9a-f]{64}, not the pinned/);
    });

    it("WINMEM-10: koffi's licence ships with those of the Node-API headers built into it", () => {
        const text = koffiLicence(repoRoot).toString('utf8');
        expect(text).toContain('== koffi/LICENSE.txt ==');
        expect(text).toContain('Niels Martign');
        expect(text).toContain('== koffi/vendor/node-addon-api/LICENSE.md ==');
        expect(text).toContain('== koffi/vendor/node-api-headers/LICENSE ==');
    });
});
