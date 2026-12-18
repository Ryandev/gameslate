import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import * as ResEdit from 'resedit';
import { describe, expect, it } from 'vitest';
import { gameSlateExe, hostNode, sha256Of, zipEntries } from '../tools/package-windows-tester.mjs';
import {
    exeStrings,
    exeVersion,
    readExe,
    readTarGzFile,
    SEA_FUSE,
    seaBlob,
    seaExe,
} from '../tools/windows-exe.mjs';

/*
 * GameSlate.exe (docs/specs/windows.md, WINDOWS-27, 28), made here from a stand-in node.exe: a
 * small PE carrying what Node's has (its version resource, an icon, the unflipped fuse, a
 * signature). Windows' own reading of the real one is CI's (tools/windows-smoke.mjs,
 * tools/windows-tray-check.mjs).
 */

const repoRoot = path.resolve(import.meta.dirname, '..');
const ICON = fs.readFileSync(path.join(repoRoot, 'deploy/windows/gameslate.ico'));
const NODE_STRINGS = {
    CompanyName: 'Node.js',
    ProductName: 'Node.js',
    FileDescription: 'Node.js JavaScript Runtime',
    FileVersion: '24.24.0',
    ProductVersion: '24.24.0',
    OriginalFilename: 'node.exe',
    InternalName: 'node',
    LegalCopyright: 'Copyright Node.js contributors. MIT license.',
    /* one GameSlate doesn't set: it must go too */
    SpecialBuild: 'Node.js',
};
/* a made-up icon of Node's: one 1x1 picture, so GameSlate's (several sizes) is told apart */
const NODE_ICON = ResEdit.Data.IconFile.from(ICON).icons.slice(0, 1);

/* a PE as Node ships it: version resource and icon, the fuse in its data, a certificate table */
function fakeNodeExe({ fuses = 1, signed = true, versionInfo = true } = {}): Buffer {
    const exe = ResEdit.NtExecutable.createEmpty(false, false);
    const res = ResEdit.NtExecutableResource.from(exe);
    if (versionInfo) {
        const info = ResEdit.Resource.VersionInfo.createEmpty();
        info.lang = 1033;
        info.setStringValues({ lang: 1033, codepage: 1200 }, NODE_STRINGS);
        info.setFileVersion(24, 24, 0, 0, 1033);
        info.outputToResourceEntries(res.entries);
    }
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
        res.entries,
        1,
        1033,
        NODE_ICON.map(i => i.data),
    );
    res.outputResource(exe);
    exe.setExtraData(Buffer.from(`padding ${`${SEA_FUSE}:0 `.repeat(fuses)}end`));
    const bin = Buffer.from(exe.generate());
    if (!signed) return bin;
    /* a certificate table over the last 8 bytes, as signtool leaves one at the end */
    const pe = bin.readUInt32LE(0x3c);
    const dirs = pe + 24 + (bin.readUInt16LE(pe + 24) === 0x20b ? 112 : 96);
    const cert = Buffer.alloc(8, 0x55);
    bin.writeUInt32LE(bin.length, dirs + 4 * 8);
    bin.writeUInt32LE(cert.length, dirs + 4 * 8 + 4);
    return Buffer.concat([bin, cert]);
}

const BLOB = Buffer.from('a made-up SEA preparation blob');
const OPTIONS = { version: '2.4.0', nodeVersion: 'v24.24.0', icon: ICON };

describe('seaExe', () => {
    it("WINDOWS-27: GameSlate's version resource, every one of Node's strings replaced, and its icon", () => {
        const node = fakeNodeExe();
        expect(readExe(node).strings.FileDescription).toBe('Node.js JavaScript Runtime');
        const got = readExe(seaExe(node, BLOB, OPTIONS));
        expect(got.strings).toEqual(exeStrings('2.4.0', 'v24.24.0'));
        expect(got.strings.FileDescription).toBe('GameSlate');
        expect(got.strings.ProductName).toBe('GameSlate');
        expect(got.strings.OriginalFilename).toBe('GameSlate.exe');
        expect(got.strings.FileVersion).toBe('2.4.0');
        /* Node is named once, as what it runs on, never as the program */
        expect(Object.entries(got.strings).filter(([, v]) => v.includes('Node'))).toEqual([
            ['Comments', 'Runs on Node.js v24.24.0 (its licence: node.LICENSE)'],
        ]);
        /* 2.4 in the numbers Windows sorts versions by */
        expect(got.fileVersion).toBe((2 << 16) | 4);
        expect(got.icons).toBe(ResEdit.Data.IconFile.from(ICON).icons.length);
        expect(got.icons).not.toBe(NODE_ICON.length);
    });

    it('WINDOWS-27: the blob in as NODE_SEA_BLOB and the fuse flipped, in the same pass', () => {
        const node = fakeNodeExe();
        expect(readExe(node).fuseFlipped).toBe(false);
        const got = readExe(seaExe(node, BLOB, OPTIONS));
        expect(got.blob).toEqual(BLOB);
        expect(got.fuseFlipped).toBe(true);
    });

    it("WINDOWS-27: Node's signature is dropped (a changed file can't keep it)", () => {
        const node = fakeNodeExe();
        expect(readExe(node).signed).toBe(true);
        expect(readExe(seaExe(node, BLOB, OPTIONS)).signed).toBe(false);
    });

    it('WINDOWS-27: the same node.exe and blob give the same bytes', () => {
        const node = fakeNodeExe();
        expect(sha256Of(seaExe(node, BLOB, OPTIONS))).toBe(sha256Of(seaExe(node, BLOB, OPTIONS)));
    });

    it("WINDOWS-27: refuses a file that isn't an untouched node.exe", () => {
        expect(() => seaExe(fakeNodeExe({ fuses: 0 }), BLOB, OPTIONS)).toThrow(/no unflipped/);
        expect(() => seaExe(fakeNodeExe({ fuses: 2 }), BLOB, OPTIONS)).toThrow(/twice/);
        expect(() => seaExe(fakeNodeExe({ versionInfo: false }), BLOB, OPTIONS)).toThrow(
            /one version resource/,
        );
        const once = seaExe(fakeNodeExe(), BLOB, OPTIONS);
        expect(() => seaExe(once, BLOB, OPTIONS)).toThrow(/already holds NODE_SEA_BLOB/);
    });

    it('WINDOWS-27: the version must be x.y.z', () => {
        expect(exeVersion('2.4.0')).toEqual([2, 4, 0, 0]);
        expect(() => exeVersion('2.4')).toThrow(/x\.y\.z/);
        expect(() => exeVersion('2.4.0-rc1')).toThrow(/x\.y\.z/);
    });
});

describe('seaBlob', () => {
    it("WINDOWS-28: Node's own blob of sea-main.cjs, made by the Node it's given", () => {
        const main = path.join(repoRoot, 'deploy/windows/sea-main.cjs');
        const blob = seaBlob(process.execPath, main);
        /* the script goes in as its text, with no code cache (import() needs none) */
        expect(blob.includes(fs.readFileSync(main))).toBe(true);
        expect(seaBlob(process.execPath, main)).toEqual(blob);
    });

    it('WINDOWS-28: a Node that fails to make it stops the build', () => {
        const notNode = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-test-')), 'node');
        fs.writeFileSync(notNode, '#!/bin/sh\necho "no such option" >&2\nexit 3\n', {
            mode: 0o755,
        });
        expect(() => seaBlob(notNode, path.join(repoRoot, 'deploy/windows/sea-main.cjs'))).toThrow(
            /blob: .*node failed: no such option/,
        );
    });
});

/* a .tar.gz of `files`, ustar headers as nodejs.org's tarballs have them */
function tarGz(files: Array<[name: string, data: string]>, prefix = ''): Buffer {
    const blocks = files.flatMap(([name, data]) => {
        const header = Buffer.alloc(512);
        header.write(name, 0, 'utf8');
        header.write(prefix, 345, 'utf8');
        header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
        header.write('0', 156, 'ascii');
        header.write('ustar\0', 257, 'ascii');
        const body = Buffer.alloc(Math.ceil(data.length / 512) * 512);
        body.write(data);
        return [header, body];
    });
    return zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

describe('readTarGzFile', () => {
    it("WINDOWS-28: one file's bytes, past the files before it", () => {
        const tgz = tarGz([
            ['node-v24.1.0-linux-x64/README.md', 'x'.repeat(700)],
            ['node-v24.1.0-linux-x64/bin/node', 'the node binary'],
        ]);
        expect(readTarGzFile(tgz, 'node-v24.1.0-linux-x64/bin/node').toString()).toBe(
            'the node binary',
        );
        /* a long name split into ustar's prefix and name */
        const split = tarGz([['bin/node', 'split node']], 'node-v24.1.0-linux-x64');
        expect(readTarGzFile(split, 'node-v24.1.0-linux-x64/bin/node').toString()).toBe(
            'split node',
        );
        expect(() => readTarGzFile(tgz, 'node-v24.1.0-linux-x64/bin/npm')).toThrow(
            /no node-v24.1.0-linux-x64\/bin\/npm/,
        );
    });
});

describe('hostNode', () => {
    const tgz = tarGz([['node-v24.1.0-linux-x64/bin/node', 'linux node']]);
    const pin = {
        version: 'v24.1.0',
        file: 'node-v24.1.0-win-x64.zip',
        sha256: 'a'.repeat(64),
        linux: { file: 'node-v24.1.0-linux-x64.tar.gz', sha256: sha256Of(tgz) },
    };
    const zip = zipEntries([
        { name: 'node-v24.1.0-win-x64/node.exe', data: Buffer.from('windows node') },
    ]);
    /* the tarball already in the cache, so nothing is downloaded */
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-cache-'));
    fs.writeFileSync(path.join(cache, pin.linux.file), tgz);

    it("WINDOWS-28: the pin's own Node for this machine: the zip's node.exe on Windows, the tarball's on Linux", async () => {
        const onWindows = await hostNode({ zip, pin }, cache, 'win32-x64');
        expect(onWindows).toEqual({ name: 'node.exe', data: Buffer.from('windows node') });
        const onLinux = await hostNode({ zip, pin }, cache, 'linux-x64');
        expect(onLinux).toEqual({ name: 'node', data: Buffer.from('linux node') });
    });

    it('WINDOWS-28: a tarball that differs from the pin is refused; another machine is named', async () => {
        const other = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-cache-'));
        fs.writeFileSync(path.join(other, pin.linux.file), Buffer.from('changed'));
        await expect(hostNode({ zip, pin }, other, 'linux-x64')).rejects.toThrow(/refused/);
        await expect(hostNode({ zip, pin }, cache, 'darwin-arm64')).rejects.toThrow(
            /Windows x64 or Linux x64, not darwin-arm64/,
        );
    });
});

describe('gameSlateExe', () => {
    it.skipIf(process.platform === 'win32')(
        "WINDOWS-27, WINDOWS-28: the zip's node.exe, with the blob the pin's own Node for this machine made, and GameSlate's resources",
        async () => {
            /* the pin's Linux node: a script that writes the blob it was asked for, by its own name */
            const linuxNode = '#!/bin/sh\nprintf "blob made by the pinned linux node" > sea.blob\n';
            const tgz = tarGz([['node-v24.1.0-linux-x64/bin/node', linuxNode]]);
            const pin = {
                version: 'v24.1.0',
                file: 'node-v24.1.0-win-x64.zip',
                sha256: 'a'.repeat(64),
                linux: { file: 'node-v24.1.0-linux-x64.tar.gz', sha256: sha256Of(tgz) },
            };
            const zip = zipEntries([
                { name: 'node-v24.1.0-win-x64/node.exe', data: fakeNodeExe() },
            ]);
            const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-cache-'));
            fs.writeFileSync(path.join(cache, pin.linux.file), tgz);
            const got = readExe(
                await gameSlateExe(repoRoot, { zip, pin }, '2.4.0', {
                    cacheDir: cache,
                    host: 'linux-x64',
                }),
            );
            expect(got.blob?.toString()).toBe('blob made by the pinned linux node');
            expect(got.fuseFlipped).toBe(true);
            expect(got.strings).toEqual(exeStrings('2.4.0', 'v24.1.0'));
            expect(got.icons).toBe(ResEdit.Data.IconFile.from(ICON).icons.length);
        },
    );
});
