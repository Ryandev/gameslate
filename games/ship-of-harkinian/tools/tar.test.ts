import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { neededPath } from './soh-source.js';
import { readTar } from './tar.js';

function header(name: string, type: string, size: number, prefix = ''): Buffer {
    const h = Buffer.alloc(512);
    h.write(name, 0, 'utf8');
    h.write(size.toString(8).padStart(11, '0'), 124, 'ascii');
    h.write(type, 156, 'ascii');
    h.write('ustar\u000000', 257, 'ascii');
    h.write(prefix, 345, 'utf8');
    h.fill(0x20, 148, 156);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, '0')}\u0000 `, 148, 'ascii');
    return h;
}

function member(name: string, type: string, data: string, prefix = ''): Buffer[] {
    const body = Buffer.from(data);
    const pad = Buffer.alloc((512 - (body.length % 512)) % 512);
    return [header(name, type, body.length, prefix), body, pad];
}

function paxRecord(key: string, value: string): string {
    const rest = ` ${key}=${value}\n`;
    let len = rest.length + 1;
    while (`${len}${rest}`.length !== len) len++;
    return `${len}${rest}`;
}

function chunked(buf: Buffer, size: number): AsyncIterable<Buffer> {
    const chunks: Buffer[] = [];
    for (let i = 0; i < buf.length; i += size) chunks.push(buf.subarray(i, i + size));
    return Readable.from(chunks);
}

describe('readTar', () => {
    it('reads ustar prefixes, pax paths and GNU long names, skipping unread data', async () => {
        const longName = `top/${'d/'.repeat(80)}long.cpp`;
        const tar = Buffer.concat([
            ...member('pax_global_header', 'g', paxRecord('comment', 'abc')),
            ...member('top/', '5', ''),
            ...member('a.txt', '0', 'alpha', 'top/dir'),
            ...member('ignored', 'x', paxRecord('path', 'top/from-pax.h')),
            ...member('short', '0', 'pax data'),
            ...member('././@LongLink', 'L', `${longName}\u0000`),
            ...member('trunc', '0', 'x'.repeat(700)),
            ...member('link', '2', ''),
            Buffer.alloc(1024),
        ]);
        const seen: Array<[string, boolean, string]> = [];
        for await (const e of readTar(chunked(tar, 300))) {
            seen.push([e.name, e.isFile, e.name.endsWith('.h') ? (await e.read()).toString() : '']);
        }
        expect(seen).toEqual([
            ['top', false, ''],
            ['top/dir/a.txt', true, ''],
            ['top/from-pax.h', true, 'pax data'],
            [longName, true, ''],
            ['link', false, ''],
        ]);
    });

    it('fails loud on a corrupt header', async () => {
        const bad = header('a', '0', 0);
        bad[0] = 0x62;
        await expect(readTar(chunked(bad, 512)).next()).rejects.toThrow(/checksum/);
    });
});

describe('neededPath', () => {
    it.each<[string, string | undefined]>([
        ['Shipwright-abc/soh/include/tables/scene_table.h', 'soh/include/tables/scene_table.h'],
        [
            'Shipwright-abc/soh/soh/Enhancements/randomizer/location_access/dungeons/x.cpp',
            'soh/soh/Enhancements/randomizer/location_access/dungeons/x.cpp',
        ],
        ['Shipwright-abc/soh/soh/Enhancements/randomizer/location_access/../../evil', undefined],
        ['Shipwright-abc/README.md', undefined],
        ['soh/include/tables/scene_table.h', undefined],
    ])('%s', (name, expected) => {
        expect(neededPath(name)).toBe(expected);
    });
});
