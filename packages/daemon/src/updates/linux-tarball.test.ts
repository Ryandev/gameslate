import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { packReproducibleTarGz } from '../../../../tools/reproducible-tar.mjs';
import { unpackRelease } from './linux-tarball.js';

/* docs/specs/linux-install.md, LINUXINSTALL-58: what the updater opens, and what it refuses */

const TOP = 'mabel-2.7.0';
let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-tarball-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/* one tar entry, written byte by byte, so a hostile one can be made */
function entry(
    name: string,
    change: { type?: string; data?: string; prefix?: string } = {},
): Buffer {
    const data = Buffer.from(change.data ?? '');
    const header = Buffer.alloc(512);
    header.write(name, 0);
    header.write('0000644\0', 100);
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write(change.type ?? '0', 156);
    header.write('ustar\0', 257);
    header.write(change.prefix ?? '', 345);
    header.fill(0x20, 148, 156);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
const END = Buffer.alloc(1024);
const tarGz = (...blocks: Buffer[]): Buffer => zlib.gzipSync(Buffer.concat([...blocks, END]));
const into = (): string => path.join(dir, 'out');
const filesIn = (folder: string): string[] =>
    fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(found => !found.isDirectory())
        .map(found => path.relative(folder, path.join(found.parentPath, found.name)))
        .sort();

describe('unpackRelease', () => {
    it('LINUXINSTALL-58: one that unpacks to more than a release does, in size or in files, is refused', () => {
        fs.mkdirSync(path.join(dir, 'made', TOP), { recursive: true });
        for (const name of ['one', 'two'])
            fs.writeFileSync(path.join(dir, 'made', TOP, name), 'x'.repeat(3000));
        const tarball = packReproducibleTarGz(path.join(dir, 'made'), TOP);
        const roomy = { bytes: 64 * 1024, entries: 10 };
        expect(() => unpackRelease(tarball, TOP, into(), { ...roomy, bytes: 4096 })).toThrow(
            'files-mismatch',
        );
        expect(() => unpackRelease(tarball, TOP, into(), { ...roomy, entries: 1 })).toThrow(
            'files-mismatch',
        );
        unpackRelease(tarball, TOP, into(), roomy);
    });

    it('LINUXINSTALL-58: writes what the release tools pack, files it never heard of among them, and keeps what may run', () => {
        const long = `web/${'folder-with-a-long-name/'.repeat(5)}a-file-whose-name-is-long-too.js`;
        const made = path.join(dir, 'made', TOP);
        for (const [name, text, mode] of [
            ['install-release.sh', '#!/bin/sh\n', 0o755],
            ['something-of-2030/new.bin', 'x'.repeat(1500), 0o644],
            [long, 'long', 0o644],
            ['empty', '', 0o644],
        ] as const) {
            fs.mkdirSync(path.dirname(path.join(made, name)), { recursive: true });
            fs.writeFileSync(path.join(made, name), text, { mode });
        }
        unpackRelease(packReproducibleTarGz(path.join(dir, 'made'), TOP), TOP, into());
        expect(filesIn(into())).toEqual(filesIn(made));
        expect(filesIn(into())).toHaveLength(4);
        for (const name of filesIn(made))
            expect(fs.readFileSync(path.join(into(), name)), name).toEqual(
                fs.readFileSync(path.join(made, name)),
            );
        expect(fs.statSync(path.join(into(), 'install-release.sh')).mode & 0o100).toBe(0o100);
        expect(fs.statSync(path.join(into(), 'empty')).mode & 0o111).toBe(0);
    });

    it.each([
        ['a link', entry(`${TOP}/link`, { type: '2' })],
        ['a hard link', entry(`${TOP}/link`, { type: '1' })],
        ['a device', entry(`${TOP}/device`, { type: '3' })],
        ['a header of another kind', entry(`${TOP}/more`, { type: 'x' })],
        ['a second top folder', entry('other/file')],
        ['a file beside the top folder', entry('file')],
        ['a file in the top folder’s place', entry(TOP)],
        ['a name that leaves the folder', entry(`${TOP}/../evil`)],
        ['one that leaves it through the prefix', entry('evil', { prefix: `${TOP}/web/../..` })],
        ['an absolute name', entry('/evil')],
        ['a doubled slash', entry(`${TOP}//evil`)],
        ['a dot', entry(`${TOP}/./evil`)],
        ['a backslash', entry(`${TOP}/web\\evil`)],
        ['a new line in a name', entry(`${TOP}/a\nb`)],
        ['a file twice', Buffer.concat([entry(`${TOP}/a`), entry(`${TOP}/a`)])],
        [
            'a file where a folder was',
            Buffer.concat([entry(`${TOP}/a`, { type: '5' }), entry(`${TOP}/a`)]),
        ],
    ])('LINUXINSTALL-58: refuses %s', (_what, blocks) => {
        expect(() => unpackRelease(tarGz(entry(`${TOP}/good`), blocks), TOP, into())).toThrow(
            'files-mismatch',
        );
        expect(fs.readdirSync(dir)).toEqual(['out']);
    });

    it('LINUXINSTALL-58: refuses what isn’t a whole tarball', () => {
        const good = entry(`${TOP}/good`, { data: 'x'.repeat(600) });
        const cut = zlib.gzipSync(good.subarray(0, 700));
        const noEnd = zlib.gzipSync(good);
        const changed = Buffer.from(good);
        changed[0] = 'n'.charCodeAt(0);
        const whole = tarGz(good);
        for (const bytes of [cut, noEnd, tarGz(changed), whole.subarray(0, 40), Buffer.from('x')]) {
            fs.rmSync(into(), { recursive: true, force: true });
            expect(() => unpackRelease(bytes, TOP, into())).toThrow('files-mismatch');
        }
        fs.rmSync(into(), { recursive: true, force: true });
        unpackRelease(whole, TOP, into());
        expect(filesIn(into())).toEqual(['good']);
    });
});
