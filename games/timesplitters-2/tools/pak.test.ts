import { describe, expect, it } from 'vitest';
import { readP8ck, readPadNodes } from './pak.js';

/* A two-file P8CK: header, then names, then data, then the directory. */
function makePak(entries: Array<[string, string]>): Buffer {
    const names = Buffer.concat(entries.map(([n]) => Buffer.from(`${n}\0`, 'latin1')));
    const datas = entries.map(([, d]) => Buffer.from(d, 'latin1'));
    const strOff = 16;
    const dataOff = strOff + names.length;
    const dirOff = dataOff + datas.reduce((s, d) => s + d.length, 0);
    const header = Buffer.alloc(16);
    header.write('P8CK', 0, 'latin1');
    header.writeUInt32LE(dirOff, 4);
    header.writeUInt32LE(entries.length, 8);
    header.writeUInt32LE(strOff, 12);
    const dir = Buffer.alloc(12 * entries.length);
    let nameOff = 0;
    let off = dataOff;
    entries.forEach(([n], i) => {
        dir.writeUInt32LE(nameOff, i * 12);
        dir.writeUInt32LE(datas[i]?.length ?? 0, i * 12 + 4);
        dir.writeUInt32LE(off, i * 12 + 8);
        nameOff += n.length + 1;
        off += datas[i]?.length ?? 0;
    });
    return Buffer.concat([header, names, ...datas, dir]);
}

describe('readP8ck', () => {
    it('maps lower-cased names to their bytes', () => {
        const files = readP8ck(
            makePak([
                ['BG/Level1.XBR', 'abc'],
                ['pad/x.raw', 'de'],
            ]),
            't',
        );
        expect([...files.keys()]).toEqual(['bg/level1.xbr', 'pad/x.raw']);
        expect(files.get('bg/level1.xbr')?.toString('latin1')).toBe('abc');
        expect(files.get('pad/x.raw')?.toString('latin1')).toBe('de');
    });

    it('rejects a file without the P8CK magic', () => {
        const pak = makePak([['a', 'b']]);
        pak.write('ZZZZ', 0, 'latin1');
        expect(() => readP8ck(pak, 'bad.pak')).toThrow(/Unexpected pak magic in bad\.pak/);
    });
});

function padNode(x: number, y: number, z: number): Buffer {
    const b = Buffer.alloc(32);
    b.writeFloatLE(x, 12);
    b.writeFloatLE(y, 16);
    b.writeFloatLE(z, 20);
    return b;
}

describe('readPadNodes', () => {
    it('reads the main table, skips links, then reads the extra table as float32', () => {
        const header = Buffer.alloc(12);
        header.writeUInt32LE(1, 4);
        header.writeUInt32LE(1, 8);
        const extraCount = Buffer.alloc(4);
        extraCount.writeUInt32LE(1, 0);
        const pad = Buffer.concat([
            header,
            padNode(1.5, -2, 3),
            Buffer.alloc(20),
            extraCount,
            padNode(0.1, 0, 0),
        ]);
        const nodes = readPadNodes(pad);
        expect(nodes).toHaveLength(2);
        expect(nodes[0]).toEqual({ x: 1.5, y: -2, z: 3 });
        /* struct "f" widens float32 to double, so 0.1 comes back as the float32 neighbour. */
        expect(nodes[1]?.x).toBe(Math.fround(0.1));
    });

    it('treats a missing extra table as empty', () => {
        const header = Buffer.alloc(12);
        header.writeUInt32LE(1, 4);
        expect(readPadNodes(Buffer.concat([header, padNode(1, 2, 3)]))).toHaveLength(1);
    });
});
